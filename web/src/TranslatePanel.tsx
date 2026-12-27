import {LinkedReading,type LinkedOptions} from './LinkedReading'
import {useDesk} from './lab/types'
import {BookMarked,Columns2} from 'lucide-react'
import {ReadingDock,ReadingNote,readingSize} from './ReadingDock'
import {Bilingual,type Trace} from './Bilingual'
import {paragraphPairs} from './paragraphPairs'
import type {Guide} from './catalog'
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,CheckCheck,ChevronDown,Copy,Languages,NotebookPen,Settings2} from 'lucide-react'
import {call,copy,explain,notify,start,useEvent,type Preferences} from './bridge'
import {Button,Modal} from './ui'
import type {PdfSelection} from './pdf/PdfView'
import type {Rect} from './types'

export interface Source {text:string;page:number;rects:Rect[]}
export interface TranslationRequest {source:Source;fire:boolean}
interface Props {
 link?:LinkedOptions;trace:Trace;shown:boolean;guide?:Guide;abstract?:string;paperId:string;
 prefs:Preferences;page:number;pages:number;available:boolean;selection:PdfSelection|null;request?:TranslationRequest
 getText:(n:number)=>Promise<string>;settings:()=>void;setPref:(k:string,v:string)=>Promise<void>
 save:(s:Source,t:string)=>void;goTo:(n:number)=>void
}
interface HistoryItem {id:number;effort?:string;page:number;preview:string;target:string;model:string;date:string;kind:string}
interface Result {requestedModel?:string;prior?:boolean;terms?:string;full?:boolean;auto?:boolean;pinned?:boolean;source:Source;effort?:string;out:string;cached:boolean;error?:string;done:boolean;target:string;model:string}

function describe(model:string,effort?:string){
 return model+(effort==='medium'?' · 中':model==='gpt-6.3-astra'?' · 旧版':'')
}
function Elapsed({from}:{from:number}){
 const [elapsed,set]=useState(0)
 useEffect(()=>{
   const t=window.setInterval(()=>set(Math.round((performance.now()-from)/100)/10),300)
   return ()=>clearInterval(t)
 },[from])
 return <small>{elapsed.toFixed(1)} s</small>
}

export function TranslatePanel({link,trace,shown,paperId,guide,abstract,prefs,page,pages,available,selection,request,getText,settings,setPref,save,goTo}:Props){
 const desk=useDesk()
 const panel=useRef<HTMLDivElement>(null)
 const sourceRead=useRef(0)
 const [stored,update]=useState<Result|null>(null),[busy,run]=useState(false)
 const [manual,write]=useState(false),[text,setText]=useState(''),[history,setHistory]=useState<HistoryItem[]>([])
 const [range,plan]=useState(false),[from,first]=useState(1),[to,last]=useState(1)
 const [running,batch]=useState(''),[log,display]=useState(false),[progress,report]=useState('')
 const series=useRef(0),since=useRef(0)
 const [parallel,align]=useState(true)
 const following=prefs.followPage!=='off'
 const linked=!!link
 // Hold at most this page's result. Only the explicit linked view can reveal
 // history with different settings. Toggling layouts needs no second read.
 const result=!linked&&stored?.auto&&stored.prior?null:stored
 const [revision,refresh]=useState(0)
 const [lookup,checking]=useState(false)
 const attached=!!(linked&&result&&!manual&&result.source.page===page&&(result.out||busy))
 const spread=!!(attached&&link?.mode==='text')
 useLayoutEffect(()=>{
    const resize=link?.resize
    resize?.(spread)
    return ()=>resize?.(false)
 },[spread,link?.resize])
 const pairs=useMemo(()=>!attached&&result?.full&&result.done?paragraphPairs(result.source.text,result.out):[],[attached,result])
 const paired=parallel&&pairs.length>0
 const [state,stage]=useState<'local'|'connecting'|'thinking'>('local')
 useEvent<{job:string}>('connected',d=>{if(d.job===active.current)stage('thinking')})
 const [error,warn]=useState(''),[open,expand]=useState(true)
 const active=useRef(''),seq=useRef(0),frame=useRef(0),buffer=useRef('')

 useEvent<{job:string;part:string}>('delta',d=>{
   if(d.job!==active.current)return
   buffer.current+=d.part
   if(!frame.current)frame.current=requestAnimationFrame(()=>{
     frame.current=0
     const out=buffer.current
     update(r=>r&&!r.done&&!r.error?{...r,out}:r)
   })
 })
 function stopAll(){series.current++;batch('');report('已停止，完成的页面仍可从译文历史查看。');cancel()}
 function cancel(){
   const job=active.current
   if(job)void call('cancel',{job})
   active.current=''
   seq.current++;run(false)
   cancelAnimationFrame(frame.current);frame.current=0
   update(r=>r&&!r.done?{...r,out:buffer.current,error:'已停止，当前内容可能不完整。'}:r)
 }
 useEffect(()=>()=>{sourceRead.current++;series.current++;seq.current++;cancelAnimationFrame(frame.current);if(active.current)void call('cancel',{job:active.current})},[])
 async function translate(source:Source,only=false,kind='excerpt'){
   if(!source.text.trim()){warn('当前页没有可提取的文字。可以手动粘贴原文。');return}
   if(active.current)cancel()
   sourceRead.current++
   write(false);warn('');expand(source.text.length<650);panel.current?.scrollTo({top:0})
   const version=++seq.current
   const {target,model,glossary}=prefs
   const first:Result={full:kind==='page',source,terms:glossary,out:'',cached:false,done:false,target,model,effort:model==='gpt-6.3-astra'?'medium':''}
   since.current=performance.now()
   stage(only?'local':'connecting')
   update(first);buffer.current=''
   const job=start<{text:string;cached:boolean}>('translate',{text:source.text,model,target,glossary,cachedOnly:only,paperId,page:source.page,kind})
   active.current=job.id;run(true)
   try{
     const data=await job.promise
     if(version!==seq.current)return
     const item={...first,out:data.text,done:!!data.text,cached:data.cached}
     update(item)
     return item.done?item:undefined
   }catch(e){
     if(version===seq.current)update({...first,out:buffer.current,error:explain(e)})
   }finally{
     if(version===seq.current){active.current='';run(false);cancelAnimationFrame(frame.current);frame.current=0}
   }
 }
 useEffect(()=>{if(request){series.current++;batch('');report('');void translate(request.source,!request.fire)}},[request])
 // The linked reader may show a clearly labelled older edition. Its lookup
 // cannot send model requests or change the order of the translation history.
 useEffect(()=>{
   if(!shown||!linked||result||manual||running||busy)return
   let alive=true
   void call<HistoryItem[]>('translationHistory',{paperId}).then(items=>{if(alive)setHistory(items)}).catch(()=>{})
   return ()=>{alive=false}
 },[shown,paperId,linked,!!result,manual,running,busy])
 async function lookupPage(current:number,valid:()=>boolean,explicit:boolean){
   const {target,model,glossary}=prefs
   const text=await getText(page)
   if(!valid())return
   if(!text.trim()||text.length>18000){
      if(explicit)warn(!text.trim()?'当前页没有可提取的文字。':'本页较长，请选取一段查找。')
      return
   }
   const args={text,model,target,glossary,paperId,page}
   const data=await call<{text:string;model:string;effort:string;exact:boolean}|null>('readingPage',args)
   if(!valid()||current!==seq.current)return
   if(!data?.text){
      if(explicit)warn('本页暂无本地译文。')
      return
   }
   expand(false);warn('');panel.current?.scrollTo({top:0})
   update({source:{text,page,rects:[]},out:data.text,effort:data.effort,prior:!data.exact,
     model:data.model,requestedModel:model,target,full:true,done:true,cached:true,auto:!explicit,terms:glossary})
 }
 function restorePage(){
    const version=++seq.current
    const token=++sourceRead.current
    write(false);warn('');update(null);report('')
    panel.current?.scrollTo({top:0})
    if(following){refresh(n=>n+1);return}
    const valid=()=>version===seq.current&&token===sourceRead.current
    void lookupPage(version,valid,true).catch(e=>{if(valid())warn(explain(e))})
 }
 // An excerpt stays in view on its page. Turning a page in linked mode
 // resumes local page following, including after a pending job has finished.
 useEffect(()=>{
   checking(false)
   if(!following){if(stored?.auto)update(null);return}
   if(!pages||!shown||manual||busy||running||log||active.current)return
   const same=stored?.source.page===page
   if(stored&&(!stored.full||stored.pinned)&&(!linked||same))return
   if(stored&&same&&!stored.done&&(!linked||!!stored.error))return
   const matches=stored?.requestedModel===prefs.model&&stored.target===prefs.target&&stored.terms===prefs.glossary
   if(stored?.done&&same&&(!stored.auto||matches))return
   if(stored)update(null)
   let live=true
   const current=seq.current
   const relevant=()=>live&&current===seq.current&&!active.current
   if(linked)checking(true)
   const delay=window.setTimeout(()=>void lookupPage(current,relevant,false).catch(()=>{}).finally(()=>{if(live)checking(false)}),linked?16:38)
   return ()=>{live=false;clearTimeout(delay)}
 },[paperId,page,!!pages,shown,following,prefs.model,prefs.target,prefs.glossary,manual,log,busy,running,linked,revision])
 useEffect(()=>{sourceRead.current++},[paperId,page,manual,log,shown])
 async function pageText(send:boolean){
   const token=++sourceRead.current
   try{
     const body=await getText(page)
     if(token===sourceRead.current)await translate({text:body,page,rects:[]},!send,'page')
   }catch(e){if(token===sourceRead.current)warn(explain(e))}
 }
 async function showHistory(){
   const list=await call<HistoryItem[]>('translationHistory',{paperId})
   setHistory(list);display(true)
 }
 async function recall(id:number){
   sourceRead.current++
   const version=++seq.current
   const pair=await call<{text:string;page:number;target:string;output:string;model:string;effort?:string;kind:string}>('translationPair',{paperId,id})
   if(version!==seq.current)return
   update({pinned:true,full:pair.kind==='page',source:{text:pair.text,page:pair.page,rects:[]},out:pair.output,effort:pair.effort,model:pair.model,target:pair.target,done:true,cached:true})
   panel.current?.scrollTo({top:0});display(false);write(false);warn('');report('');expand(pair.text.length<500);goTo(pair.page)
 }
 async function translateRange(){
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>pages)return
    const token=++series.current
    let cached=0,done=0,skipped:number[]=[]
    plan(false);report('');write(false);warn('')
    try{
      for(let i=from;i<=to;i++){
       if(token!==series.current)return
       batch('第 '+i+' / '+to+' 页')
       const raw=await getText(i)
       if(token!==series.current)return
       if(!raw.trim()){skipped.push(i);continue}
       const translated=await translate({text:raw,page:i,rects:[]},false,'page')
       if(token!==series.current)return
       if(!translated){report('停在第 '+i+' 页。已完成 '+done+' 页，重新选择相同范围可复用缓存。');return}
       if(translated.cached)cached++
       done++
      }
      report('完成 '+done+' 页，复用 '+cached+' 页缓存。'+(skipped.length?'无文字，已跳过第 '+skipped.join('、')+' 页。':''))
    }catch(e){if(token===series.current)warn(explain(e))}
    finally{if(token===series.current)batch('')}
 }
 function backToGuide(){
   seq.current++;sourceRead.current++
   panel.current?.scrollTo({top:0});update(null);report('');warn('')
 }
 const evidence=result&&result.done&&desk.active&&result.source.text.length<=24000?()=>desk.show({view:'capture',
    seed:{kind:'evidence',title:(guide?.code||'双语摘录')+' · 第 '+result.source.page+' 页',body:result.out,quote:result.source.text,paper:paperId,page:result.source.page}}):undefined
 const changed=result?.done&&(result.prior||result.target!==prefs.target||result.model!==prefs.model||
   (result.model==='gpt-6.3-astra'&&result.effort!=='medium')||(result.terms!==undefined&&result.terms!==prefs.glossary))
 const editions=useMemo(()=>{
   const seen=new Set<string>()
   return history.filter(h=>{
     const key=h.page+'-'+h.target
     if(h.kind!=='page'||seen.has(key))return false
     seen.add(key);return true
   }).sort((a,b)=>a.page-b.page)
 },[history])
 const compact=spread&&!!result?.done&&!running&&!busy
 const dock=<ReadingDock compact={compact} {...{busy,running,pages,prefs,setPref,manual,following,settings}} selected={!!selection}
     actions={result&&!manual?{original:()=>void copy(result.source.text),route:backToGuide,evidence,save:result.done?()=>save(result.source,result.out):undefined}:undefined}
     translate={()=>selection?translate(selection):pageText(true)} cancel={stopAll} cache={()=>linked?restorePage():pageText(false)}
     history={()=>void showHistory().catch(e=>notify(explain(e)))} enter={()=>{write(!manual);panel.current?.scrollTo({top:0})}}
     range={()=>{first(page);last(page);plan(true)}}/>
 return <div className={'trans bodyPane'+(attached?' hasLinked':'')} ref={panel} data-font={prefs.translationFace}
     style={{'--reading-type':readingSize(prefs)+'px'} as React.CSSProperties}>
  {!compact&&dock}
  {linked&&!manual&&!result&&!busy&&!running&&<div className="linkedEmpty">
    <div><Columns2/>双语联读<span className="space"/><button className="link" onClick={()=>void showHistory().catch(e=>notify(explain(e)))}>本篇译文 {editions.length}</button></div>
    <p>{lookup?'正在读取本机译文…':following?'第 '+page+' 页暂无显示的译文。选择「翻译本页」后可同屏阅读。':'随页缓存已关闭。选择「查看缓存」可读取本页译文。'}</p>
    {!!editions.length&&<nav aria-label="跳转本机译文">{editions.slice(0,8).map(h=><button key={h.id} title={h.target+' · '+describe(h.model,h.effort)} onClick={()=>void recall(h.id).catch(e=>notify(explain(e)))}>第 {h.page} 页</button>)}</nav>}
  </div>}
  {progress&&<p className="hint">{progress}</p>}
  {range&&<Modal title="按页翻译" close={()=>plan(false)}>
   <div className="dialogBody">
    <div className="pair">
     <label className="field">从第几页<input type="number" min={1} max={pages} value={from||''} onChange={e=>first(+e.target.value)}/></label>
     <label className="field">至第几页<input type="number" min={from} max={pages} value={to||''} onChange={e=>last(+e.target.value)}/></label>
    </div>
    <button className="link" onClick={()=>{first(1);last(pages)}}>选择全文（共 {pages} 页）</button>
    <p className="hint">将按顺序把选定页的文字和术语表发给 OpenAI，使用 {prefs.model} 翻译为{prefs.target}，可能产生 API 费用。已缓存的页会跳过。离开论文会停止剩余翻译。</p>
   </div>
   <div className="actions"><button className="secondary" onClick={()=>plan(false)}>取消</button><button className="primary" disabled={!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>pages} onClick={translateRange}>确认翻译</button></div>
  </Modal>}
  {log&&<Modal title="本篇译文历史" close={()=>display(false)} wide>
   <div className="dialogBody logs">
    {history.length?<><p className="hint">最近 {history.length} 条本地译文。点击可回到原页。</p>
      {history.map(h=><button key={h.id} onClick={()=>recall(h.id)}><strong>P{h.page} · {h.kind==='page'?'整页':'选段'} · {h.target}</strong><small>{describe(h.model,h.effort)} · {new Date(h.date).toLocaleDateString()}</small><span>{h.preview}</span></button>)}</>:<p className="hint">还没有保存的译文。完整译文会自动保存在本机。</p>}
   </div>
  </Modal>}
  {manual&&<div className="manual"><textarea rows={5} value={text} placeholder="输入或粘贴需要翻译的文字…" maxLength={18000} onChange={e=>setText(e.target.value)}/><button className="primary" disabled={!text.trim()} onClick={()=>translate({page,text,rects:[]})}><Languages/>翻译</button></div>}
  {error&&<div className="error">{error}</div>}
  {result&&!manual?<div className="translation">
    {linked&&(!result.full||result.pinned||result.source.page!==page)&&!busy&&!running&&<button className="link linkedReset" onClick={restorePage}>回到第 {page} 页的整页译文</button>}
    {!attached&&<div className="partTitle translationTitle">
     <button className="foldSource" title="展开或折叠原文" aria-expanded={open&&!paired}
       onClick={()=>{if(paired){align(false);expand(true)}else expand(!open)}}><ChevronDown style={{transform:open&&!paired?'none':'rotate(-90deg)'}}/>原文</button>
     <button className="resultPage" title="定位本段所属页" onClick={()=>goTo(result.source.page)}>第 {result.source.page} 页</button>
     {result.cached&&<span className="cache" title="本地缓存" aria-label="本地缓存"><CheckCheck/></span>}
     <div className="space"/>
     {pairs.length>0&&<button onClick={()=>{if(paired)expand(false);align(!paired)}} className="alignMode" aria-pressed={paired}><Columns2/>{paired?'整页译文':'逐段对照'}</button>}
     <Button label="复制译文" disabled={!result.out} onClick={()=>copy(result.out)}><Copy/></Button>
    </div>}
    {open&&!paired&&!attached&&<div className="original">{result.source.text}</div>}
    {changed&&<p className="hint oldReading"><span>本机历史译文 · {result.target} · {describe(result.model,result.effort)}。设置可能已变化。</span>
      {!busy&&!running&&<button className="link" onClick={()=>translate(result.source,false,result.full?'page':'excerpt')}>按当前偏好翻译</button>}</p>}
    {busy&&!result.out&&<div className="connecting"><i className="pulseBeam"/>{state==='local'?'正在查找缓存':state==='thinking'?'已连接，等待首段译文':'正在请求译文'}<Elapsed from={since.current}/></div>}
    {attached&&link?<LinkedReading key={result.source.page+'-'+result.full} link={link} tools={compact?dock:undefined} paper={paperId} page={page}
       source={result.source.text} output={result.out} finished={result.done} full={!!result.full} supplied={result.source.rects}
       active={shown} target={result.target} name={guide?.code||'双语证据'} selection={selection?.page===page?selection.text:undefined}/>:paired?<Bilingual key={result.source.page} name={guide?.code||'双语证据'} page={result.source.page} paper={paperId} pairs={pairs}
       trace={trace} selection={selection?.page===result.source.page?selection.text:undefined}/>:<>
       {result.full&&result.done&&!pairs.length&&result.source.text.includes('\n\n')&&<p className="duoHelp">分段或编号无法一一对应，已保留整页译文。</p>}
       {result.out&&<div className={'translated '+(busy?'typing':'')}>{result.out}</div>}
    </>}
    {result.error&&<div className="error">{result.error}</div>}
    {!busy&&!result.done&&!result.error&&<p className="hint">没有找到这段文字的本地译文。</p>}
    {!busy&&!running&&!result.done&&<button className="link" onClick={()=>translate(result.source,false,result.full?'page':'excerpt')}>{result.target!==prefs.target?'翻译为'+prefs.target:'翻译这段文字'}</button>}
    <div className="resultTools">
     <span title={describe(result.model,result.effort)}>{result.target} · {result.full?'整页':'选段'}</span>
     <div className="space"/>
     {attached&&<Button label="复制译文" disabled={!result.out} onClick={()=>copy(result.out)}><Copy/></Button>}
     <Button label="复制原文" onClick={()=>copy(result.source.text)}><Copy/></Button>
     {desk.active&&<Button label="将双语选段存为项目证据" disabled={!evidence} onClick={()=>evidence?.()}><BookMarked/></Button>}
     <Button label="存为笔记" disabled={!result.done} onClick={()=>save(result.source,result.out)}><NotebookPen/></Button>
    </div>
    {result.done&&<small className="translationSource">{describe(result.model,result.effort)}</small>}
    <button className="link" onClick={backToGuide} disabled={busy||!!running}>返回精读路线</button>
   </div>:!manual&&<ReadingNote guide={guide} abstract={abstract} page={page} pages={pages} go={goTo} selection={selection?.text.length}
        translate={()=>{if(selection)void translate(selection)}}/>}
   {!available&&<button className="keyHint" onClick={settings}><Settings2/><div>设置 OpenAI 密钥<p>仍可阅读论文和查看本地译文</p></div><ArrowRight/></button>}

   <div className="modelInfo"><span className="activeModel">{prefs.model}</span>{prefs.model==='gpt-6.3-astra'&&<span className="effortLabel">思考 · 中</span>}<p>翻译时发送所选文字和术语表。译文保存在本机。</p></div>
 </div>
}
