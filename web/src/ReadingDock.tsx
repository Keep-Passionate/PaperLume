import {useEffect,useRef,useState} from 'react'
import {BookMarked,Copy,NotebookPen,Route,BookOpen,ChevronRight,Ellipsis,FileText,History,Languages,Layers3,Minus,Plus,RefreshCw,Settings2,Square,TextCursorInput} from 'lucide-react'
import {targets,type Preferences} from './bridge'
import {Button,Select} from './ui'
import type {Guide} from './catalog'
import './reading-dock.css'

const options=Object.fromEntries(targets.map(t=>[t,t]))
type DockProps={
 compact?:boolean;busy:boolean;running:string;pages:number;selected:boolean;manual:boolean;following:boolean
 actions?:{original:()=>void;save?:()=>void;evidence?:()=>void;route:()=>void}
 prefs:Preferences;setPref:(name:string,value:string)=>Promise<void>
 translate:()=>void;cancel:()=>void;cache:()=>void;history:()=>void;range:()=>void;enter:()=>void;settings:()=>void
}
export const readingSize=(prefs:Preferences)=>Math.min(21,Math.max(14,Math.round(Number(prefs.readingSize)||16)))
export function ReadingDock({compact,actions,busy,running,pages,selected,manual,following,prefs,setPref,translate,cancel,cache,history,range,enter,settings}:DockProps){
 const [open,expand]=useState(false)
 const host=useRef<HTMLDivElement>(null)
 const doing=busy||!!running
 const size=readingSize(prefs)
 const serif=prefs.translationFace==='serif'
 useEffect(()=>{
    if(!open)return
    const outside=(e:PointerEvent)=>{if(!host.current?.contains(e.target as Node))expand(false)}
    const dismiss=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();expand(false);host.current?.querySelector<HTMLButtonElement>('.dockToggle')?.focus()}
    }
    document.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',dismiss,true)
    return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',dismiss,true)}
 },[open])
 const choose=(action:()=>void)=>{expand(false);action()}
 return <div className="readingDock" ref={host}>
   <div className="dockRow">
    {compact?<Button label="本篇译文历史" onClick={history}><History/></Button>:doing?<button className="dockStop" onClick={cancel}><Square/>{running} 停止翻译</button>:
     <button className="primary dockSend" disabled={!pages&&!selected} onClick={translate} title={selected?'翻译选文 · Alt + T':'翻译当前 PDF 页，优先使用本机已有译文'}>
      {selected?<Languages/>:<FileText/>}{selected?'翻译选文':'翻译本页'}
     </button>}
    {!compact&&!doing&&<Select label="译文语言" options={options} value={prefs.target} onChange={t=>setPref('target',t)}/>}
    <div className="space"/>
    {!compact&&<Button label="查看缓存" onClick={cache} disabled={doing||!pages}><BookOpen/></Button>}
    <button className="icon cacheFollow" aria-pressed={following} aria-label="随页缓存" disabled={doing}
      title={following?'已开启随页缓存，翻页只查本机。点击关闭':'开启随页缓存，翻页只查本机'}
      onClick={()=>setPref('followPage',following?'off':'on')}><RefreshCw/></button>
    <button className="icon dockToggle" aria-label="翻译工具" title="多页翻译、译文历史和排版" aria-expanded={open} onClick={()=>expand(!open)}><Ellipsis/></button>
   </div>
   {open&&<div className="dockFlyout">
     {compact&&<div className="dockTarget"><Select label="译文语言" options={options} value={prefs.target} onChange={t=>setPref('target',t)}/><button onClick={()=>choose(translate)}><Languages/>{selected?'翻译选文':'翻译本页'}</button></div>}
     <div>
       <button disabled={doing||!pages} onClick={()=>choose(range)}><Layers3/>多页翻译</button>
       <button disabled={doing} onClick={()=>choose(history)}><History/>译文历史</button>
       <button disabled={doing} aria-pressed={manual} onClick={()=>choose(enter)}><TextCursorInput/>{manual?'退出输入':'输入原文'}</button>
       <button onClick={()=>choose(settings)}><Settings2/>翻译偏好设置</button>
     </div>
     {actions&&!doing&&<div className="dockResult">
       <button onClick={()=>choose(actions.original)}><Copy/>复制这段原文</button>
       {actions.save&&<button onClick={()=>choose(actions.save!)}><NotebookPen/>保存译文笔记</button>}
       {actions.evidence&&<button onClick={()=>choose(actions.evidence!)}><BookMarked/>留作项目证据</button>}
       <button onClick={()=>choose(actions.route)}><Route/>查看精读路线</button>
     </div>}
     <section><span>译文字号</span>
       <Button label="减小译文字号" disabled={size<=14} onClick={()=>setPref('readingSize',String(size-1))}><Minus/></Button>
       <output>{size}</output>
       <Button label="增大译文字号" disabled={size>=21} onClick={()=>setPref('readingSize',String(size+1))}><Plus/></Button>
       <div className="space"/>
       <button aria-pressed={!serif} onClick={()=>setPref('translationFace','sans')}>黑体</button>
       <button aria-pressed={serif} onClick={()=>setPref('translationFace','serif')}>宋体</button>
     </section>
     <p>{following?'翻页只查本机已有译文。':'随页缓存已关闭。'}选择文字后，按 Alt + T 可直接翻译。</p>
   </div>}
 </div>
}

export function ReadingNote({guide,abstract,page,pages,go,selection,translate}:{guide?:Guide;abstract?:string;page:number;pages:number;go:(page:number)=>void;selection?:number;translate:()=>void}){
 const stops=guide?.jumps?.filter(j=>j.page>=1&&j.page<=pages)||[]
 const header=guide?.headline||guide?.subtitle
 const summary=guide?.summary?.trim()||abstract?.trim()||guide?.focus?.[0]
 const active=stops.findIndex(j=>j.page===page)
 let following=stops.findIndex(j=>j.page>page)
 if(following<0)following=0
 const pos=active<0?following:active
 return <div className="readingNote">
    {!!selection?<div className="readingTip"><Languages/><span>已选 {selection} 个字符</span><button onClick={translate}>翻译选文<ChevronRight/></button></div>:
    <p className="readingTip"><Languages/><span>划词或双击段落，按 <kbd>Alt</kbd> + <kbd>T</kbd> 翻译</span></p>}
    {(header||summary||stops.length>0)&&<section className="readingBrief">
      <div className="rKicker"><i/>{guide?.code||'研光'}<span className="space"/>{page} / {pages}</div>
      <h3>{header||(stops.length?'精读路线':'开始阅读')}</h3>
      <div className="rTrack">
        <i style={{width:(100*page/Math.max(1,pages))+'%'}}/>
        {stops.map((j,i)=><button key={i} style={{left:(100*(j.page-.5)/Math.max(1,pages))+'%'}}
          data-near={j.page===page||undefined} onClick={()=>go(j.page)} aria-label={'导读标记 · 第 '+j.page+' 页'} title={j.comment}/>)}
      </div>
      {summary&&<details><summary><ChevronRight/>{/[一-龥]/.test(summary)?'中文导读':'论文摘要'}</summary><p>{summary}</p></details>}
    </section>}
    {!!stops.length&&<div className="noteJumps">
      <div className="rKicker">精读线索<span className="space"/>{stops.length} 处</div>
      {stops.map((j,i)=><button key={i} aria-current={i===active?'step':undefined} data-near={i===pos||undefined} onClick={()=>go(j.page)}>
         <code>P{String(j.page).padStart(2,'0')}</code>
         <span>{j.comment}</span>
         <ChevronRight/>
      </button>)}
    </div>}
    {!stops.length&&!header&&!summary&&<div className="readerEmpty">
      <BookOpen/><h3>对照阅读</h3>
      <p>翻译本页，或选中 PDF 中的句子。原文保留在左侧，译文和摘录工具会出现在这里。</p>
    </div>}
 </div>
}
