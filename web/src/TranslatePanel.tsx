import {useDesk} from './lab/types'
import {BookMarked,Columns2,RefreshCw} from 'lucide-react'
import {Bilingual,type Trace} from './Bilingual'
import {paragraphPairs} from './paragraphPairs'
import type {Guide} from './catalog'
import {useEffect,useMemo,useRef,useState} from 'react'
import {History,Layers3,ArrowRight,BookOpen,CheckCheck,ChevronDown,Copy,FileText,Languages,Loader2,NotebookPen,Play,Settings2,Square,TextCursorInput} from 'lucide-react'
import {call,copy,explain,notify,start,targets,useEvent,type Preferences} from './bridge'
import {Button,Select,Modal} from './ui'
import type {PdfSelection} from './pdf/PdfView'
import type {Rect} from './types'

export interface Source {text:string;page:number;rects:Rect[]}
export interface TranslationRequest {source:Source;fire:boolean}
interface Props {
 trace:Trace;shown:boolean;guide?:Guide;paperId:string;
 prefs:Preferences;page:number;pages:number;available:boolean;selection:PdfSelection|null;request?:TranslationRequest
 getText:(n:number)=>Promise<string>;settings:()=>void;setPref:(k:string,v:string)=>Promise<void>
 save:(s:Source,t:string)=>void;goTo:(n:number)=>void
}
interface HistoryItem {id:number;effort?:string;page:number;preview:string;target:string;model:string;date:string;kind:string}
interface Result {terms?:string;full?:boolean;auto?:boolean;pinned?:boolean;source:Source;effort?:string;out:string;cached:boolean;error?:string;done:boolean;target:string;model:string}
const options=Object.fromEntries(targets.map(t=>[t,t]))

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

export function TranslatePanel({trace,shown,paperId,guide,prefs,page,pages,available,selection,request,getText,settings,setPref,save,goTo}:Props){
 const desk=useDesk()
 const [result,update]=useState<Result|null>(null),[busy,run]=useState(false)
 const [manual,write]=useState(false),[text,setText]=useState(''),[history,setHistory]=useState<HistoryItem[]>([])
 const [range,plan]=useState(false),[from,first]=useState(1),[to,last]=useState(1)
 const [running,batch]=useState(''),[log,display]=useState(false),[progress,report]=useState('')
 const series=useRef(0),since=useRef(0)
 const [parallel,align]=useState(true)
 const following=prefs.followPage!=='off'
 const pairs=useMemo(()=>result?.full&&result.done?paragraphPairs(result.source.text,result.out):[],[result])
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
 useEffect(()=>()=>{series.current++;seq.current++;cancelAnimationFrame(frame.current);if(active.current)void call('cancel',{job:active.current})},[])
 async function translate(source:Source,only=false,kind='excerpt'){
   if(!source.text.trim()){warn('当前页没有可提取的文字。可以手动粘贴原文。');return}
   if(active.current)cancel()
   write(false);warn('');expand(source.text.length<650)
   const version=++seq.current
   const {target,model,glossary}=prefs
   const first:Result={full:kind==='page',source,out:'',cached:false,done:false,target,model,effort:model==='gpt-6.3-astra'?'medium':''}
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
 // Never call the model on a page turn. A selected passage or a history
 // lookup remains in view until the user navigates back to page mode.
 useEffect(()=>{
   if(!following){if(result?.auto)update(null);return}
   if(!pages||!shown||manual||busy||running||log||active.current)return
   if(result&&(!result.full||result.pinned||!result.done))return
   if(result?.source.page===page&&(!result.auto||result.model===prefs.model&&result.target===prefs.target&&result.terms===prefs.glossary))return
   if(result?.source.page!==page||result.auto)update(null)
   let live=true
   const current=seq.current
   const {target,model,glossary}=prefs
   const relevant=()=>live&&current===seq.current&&!active.current
   const recallPage=async()=>{
     const text=await getText(page)
     if(!relevant()||!text.trim()||text.length>18000)return
     const out=await call<string|null>('cachedPage',{text,model,target,glossary,paperId,page})
     if(!relevant()||!out)return
     expand(false);warn('')
     update({source:{text,page,rects:[]},out,effort:model==='gpt-6.3-astra'?'medium':'',
        model,target,full:true,done:true,cached:true,auto:true,terms:glossary})
   }
   const delay=window.setTimeout(()=>void recallPage().catch(()=>{}),95)
   return ()=>{live=false;clearTimeout(delay)}
 },[paperId,page,!!pages,shown,following,prefs.model,prefs.target,prefs.glossary,manual,log])
 async function pageText(send:boolean){
   try{await translate({text:await getText(page),page,rects:[]},!send,'page')}catch(e){warn(explain(e))}
 }
 async function showHistory(){
   const list=await call<HistoryItem[]>('translationHistory',{paperId})
   setHistory(list);display(true)
 }
 async function recall(id:number){
   const version=++seq.current
   const pair=await call<{text:string;page:number;target:string;output:string;model:string;effort?:string;kind:string}>('translationPair',{paperId,id})
   if(version!==seq.current)return
   update({pinned:true,full:pair.kind==='page',source:{text:pair.text,page:pair.page,rects:[]},out:pair.output,effort:pair.effort,model:pair.model,target:pair.target,done:true,cached:true})
   display(false);write(false);warn('');report('');expand(pair.text.length<500);goTo(pair.page)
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
 return <div className="trans bodyPane">
  <div className="language"><span>自动识别</span><ArrowRight/><Select label="译文语言" options={options} value={prefs.target} onChange={t=>setPref('target',t)}/><div className="space"/><Button label="翻译偏好设置" onClick={settings}><Settings2/></Button></div>
  <div className="translationBar">
   {busy||running?<button className="secondary" onClick={stopAll}><Square/>{running} 停止翻译</button>:<>
    <button className="primary" disabled={!pages&&!selection} onClick={()=>selection?translate(selection):pageText(true)}>{selection?<Languages/>:<FileText/>}{selection?'翻译选文':'翻译本页'}</button>
    <button className="secondary" disabled={!pages} onClick={()=>pageText(false)} title="仅在本机查找本页已缓存的翻译"><BookOpen/>查看缓存</button>
    <Button label="输入原文" active={manual} onClick={()=>write(!manual)}><TextCursorInput/></Button>
   </>}
  </div>
  <div className="translateExtra">
    <button disabled={!!running||busy||!pages} onClick={()=>{first(page);last(page);plan(true)}}><Layers3/>多页翻译</button>
    <button disabled={!!running||busy} onClick={showHistory}><History/>译文历史</button>
    <button className="cacheFollow" aria-pressed={following} disabled={!!running||busy}
       title="翻页时只显示匹配的本地译文，不会发送请求" onClick={()=>setPref('followPage',following?'off':'on')}><RefreshCw/>随页缓存</button>
  </div>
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
    <div className="partTitle"><button onClick={()=>{if(paired){align(false);expand(true)}else expand(!open)}}><ChevronDown style={{transform:open&&!paired?'none':'rotate(-90deg)'}}/>原文</button>
     <button onClick={()=>goTo(result.source.page)}>第 {result.source.page} 页</button><div className="space"/>
     {pairs.length>0&&<button onClick={()=>align(!paired)} className="alignMode" aria-pressed={paired}><Columns2/>{paired?'整页译文':'逐段对照'}</button>}<Button label="复制原文" onClick={()=>copy(result.source.text)}><Copy/></Button></div>
    {open&&!paired&&<div className="original">{result.source.text}</div>}
    <div className="partTitle"><b>{result.target}</b>{result.cached&&<span className="cache"><CheckCheck/>本地缓存</span>}<div className="space"/>
     {desk.active&&<Button label="将双语选段存为项目证据" disabled={!result.done||result.source.text.length>24000} onClick={()=>desk.show({view:'capture',seed:{kind:'evidence',title:(guide?.code||'双语摘录')+' · 第 '+result.source.page+' 页',body:result.out,quote:result.source.text,paper:paperId,page:result.source.page}})}><BookMarked/></Button>}
     <Button label="存为笔记" disabled={!result.done} onClick={()=>save(result.source,result.out)}><NotebookPen/></Button>
     <Button label="复制译文" disabled={!result.out} onClick={()=>copy(result.out)}><Copy/></Button></div>
    {busy&&!result.out&&<div className="connecting"><i className="pulseBeam"/>{state==='local'?'正在查找缓存':state==='thinking'?'已连接，等待首段译文':'正在请求译文'}<Elapsed from={since.current}/></div>}
    {paired?<Bilingual key={result.source.page} name={guide?.code||'双语证据'} page={result.source.page} paper={paperId} pairs={pairs}
       trace={trace} selection={selection?.page===result.source.page?selection.text:undefined}/>:<>
       {result.full&&result.done&&!pairs.length&&result.source.text.includes('\n\n')&&<p className="duoHelp">分段或编号无法一一对应，已保留整页译文。</p>}
       {result.out&&<div className={'translated '+(busy?'typing':'')}>{result.out}</div>}
    </>}
    {result.error&&<div className="error">{result.error}</div>}
    {!busy&&!result.done&&!result.error&&<p className="hint">没有找到这段文字的本地译文。</p>}
    {!busy&&!running&&(!result.done||result.target!==prefs.target||result.model!==prefs.model||(result.model==='gpt-6.3-astra'&&result.effort!=='medium'))&&<button className="link" onClick={()=>translate(result.source,false,result.full?'page':'excerpt')}>{result.target!==prefs.target?'翻译为'+prefs.target:'翻译这段文字'}</button>}
    {result.done&&<small className="translationSource">{describe(result.model,result.effort)}</small>}
    <button className="link" onClick={()=>{seq.current++;update(null);report('');warn('')}} disabled={busy||!!running}>返回精读路线</button>
   </div>:!manual&&<div className="translateGuide"><div className="glyph"><Languages/></div>
    <h3>对照阅读</h3><p>选中一句话，或双击一个段落，<br/>点击「翻译」即可在这里对照原文。</p>
    {selection&&<button className="link" onClick={()=>translate(selection)}>翻译选中的 {selection.text.length} 个字符 <ArrowRight/></button>}
   </div>}
    {guide?.jumps?.length&&!result&&!manual?<div className="readingGuide"><b>精读路线 · {guide.code}</b>
     {guide.jumps.map(j=><button key={j.page+j.comment} className={page===j.page?'here':''} onClick={()=>goTo(j.page)}><strong>P{j.page}</strong><span>{j.comment}</span></button>)}
   </div>:null}
   {!available&&<button className="keyHint" onClick={settings}><Settings2/><div>设置 OpenAI 密钥<p>仍可阅读论文和查看本地译文</p></div><ArrowRight/></button>}

   <div className="modelInfo"><span className="activeModel">{prefs.model}</span>{prefs.model==='gpt-6.3-astra'&&<span className="effortLabel">思考 · 中</span>}<p>翻译时发送所选文字和术语表。译文保存在本机。</p></div>
 </div>
}
