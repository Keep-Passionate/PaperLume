import {type RefObject,memo,startTransition,useEffect,useMemo,useRef,useState} from 'react'
import {Link2,Unlink2,ArrowUpRight,Check,ChevronLeft,ChevronRight,FileText,Loader2} from 'lucide-react'
import type {LocalRef,Section} from '../writing/document'
import {citationKeys} from './syntax'
import {citeInText} from './article'
import type {RenderRequest,RenderReply} from './format'
import {Button} from '../ui'
import {useStable} from '../bridge'
import {checkout,park} from './parser'
import 'katex/dist/katex.min.css'

type Props={source:RefObject<HTMLTextAreaElement|null>;title:string;author:string;active?:Section;order:LocalRef[];numbers:Record<string,number>;jump:(slug:string,n:number)=>void;lookup:(key:string)=>void}
const chunk=28000
function slice(source:string,start:number){
 if(source.length<=chunk)return {source,offset:0,from:0,to:source.length}
 const balance=start>0?source.lastIndexOf('\n\n',start):-1
 const from=balance<0||start-balance>3200?start:balance+2
 const boundary=source.indexOf('\n\n',from+chunk)
 const to=boundary<0||boundary>from+chunk+3200?Math.min(source.length,from+chunk):boundary
 return {source:source.slice(from,to),offset:source.slice(0,from).split('\n').length-1,from,to}
}

export const Live=memo(function Live({active,title,author,order,numbers,jump,lookup,source}:Props){
 const [index,page]=useState(0),[text,update]=useState<RenderReply>()
 const [message,warn]=useState('')
 const [restart,renew]=useState(0)
 const pane=useRef<HTMLDivElement>(null)
 const seq=useRef(0)
 const submit=useRef<(r:RenderRequest)=>void>(()=>{})
 const length=active?.text.length||0
 const pages=Math.max(1,Math.ceil(length/chunk))
 const at=Math.min(index,pages-1)
 const local=useMemo(()=>slice(active?.text||'',at*chunk),[active?.text,at])
 useEffect(()=>{
   const w=checkout()
   let queued:RenderRequest|undefined,running=false,timer=0,stopped=false
   const stop=()=>{stopped=true;w.terminate();clearTimeout(timer)}
   function push(r:RenderRequest){
     if(stopped)return
     if(running){queued=r;return}
     running=true
     w.postMessage(r)
     timer=window.setTimeout(()=>{stop();warn('预览时间较长，已暂停。正文仍可编辑。')},5500)
   }
   w.onmessage=(e:MessageEvent<RenderReply>)=>{
     running=false;clearTimeout(timer)
     const result=e.data
     if(!stopped&&result.id===seq.current)startTransition(()=>update(result))
     if(queued){const last=queued;queued=undefined;push(last)}
   }
   w.onerror=()=>{stop();warn('即时排版暂时不可用，可重新加载预览。')}
   submit.current=push
   return ()=>{
      if(stopped||running){stop();return}
      stopped=true;clearTimeout(timer)
      park(w)
   }
 },[restart])
 useEffect(()=>{
   submit.current({id:++seq.current,source:local.source,numbers})
 },[local,numbers,restart])
 useEffect(()=>{page(0)},[active?.id])
 useEffect(()=>{pane.current?.scrollTo(0,0)},[active?.id,at])
 const markup=useMemo(()=>({__html:text?.html||''}),[text])
 const refs=useMemo(()=>{
   const used=new Set(citationKeys(local.source).map(k=>numbers[k]))
   return order.filter(r=>used.has(numbers[r.key]))
 },[order,local.source,numbers])
 const [linked,follow]=useState(()=>localStorage.getItem('tex.follow')!=='0')
 const highlighted=useRef<HTMLElement|null>(null)
 const seek=useStable((force=false)=>{
   const el=source.current,host=pane.current
   if(!linked||!el||!host||!active||!force&&document.activeElement!==el||el.value!==active.text)return
   const pos=el.selectionStart
   if(pos<local.from||pos>local.to){
     const part=Math.min(pages-1,Math.floor(pos/chunk))
     if(part!==at)page(part)
     return
   }
   if(!text||seq.current!==text.id)return
   const row=local.source.slice(0,pos-local.from).split('\n').length
   let current:HTMLElement|undefined
   for(const item of host.querySelectorAll<HTMLElement>('.texProse>[data-row]')){
     if(Number(item.dataset.row)>row)break
     current=item
   }
   if(highlighted.current!==current){
     highlighted.current?.removeAttribute('data-current')
     highlighted.current=current??null
     if(current)current.dataset.current='true'
   }
   if(!current)return
   const box=current.getBoundingClientRect(),viewport=host.getBoundingClientRect()
   if(box.top<viewport.top+6||box.top>viewport.bottom-46||
     box.height<viewport.height*.62&&box.bottom>viewport.bottom-6){
      host.scrollTop=Math.max(0,host.scrollTop+box.top-viewport.top-viewport.height*.24)
   }
 })
 useEffect(()=>{
   if(!linked||!active||!source.current){
     highlighted.current?.removeAttribute('data-current')
     highlighted.current=null
     return
   }
   const field=source.current
   let frame=0
   const onCaret=()=>{
     if(document.activeElement!==field)return
     cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>seek())
   }
   field.addEventListener('focus',onCaret)
   field.addEventListener('input',onCaret)
   document.addEventListener('selectionchange',onCaret)
   return ()=>{
     field.removeEventListener('focus',onCaret)
     field.removeEventListener('input',onCaret)
     document.removeEventListener('selectionchange',onCaret)
     cancelAnimationFrame(frame)
   }
 },[linked,active?.id,source,seek])
 useEffect(()=>{
   if(linked&&text){
     const frame=requestAnimationFrame(()=>seek())
     return ()=>cancelAnimationFrame(frame)
   }
 },[text,linked,seek])
 const issue=text?.problems[0]
 return <>
  <div className="typeLive" ref={pane}>
   <div className="typePage">
    {title&&<div className="typeTitle">{title}{author&&<small>{author}</small>}</div>}
    <h2>{active?.name||'研究简报'}</h2>
    {!active?<div className="typeIntro">请选择正文章节。编译时会按提纲顺序合并所有已写章节。</div>
      :message?<button className="typeRetry" onClick={()=>{warn('');renew(v=>v+1)}}>{message} 点击重试</button>
      :!local.source.trim()?<div className="typeIntro">开始输入，公式、表格和引用会在此处排版。</div>
      :!text?<div className="typeIntro"><Loader2 className="spin"/>正在载入排版</div>:
       <div className="texProse" data-draw={text.id} onErrorCapture={e=>{
        if(e.target instanceof HTMLImageElement)e.target.closest('.quickImage')?.classList.add('missing')
       }} onClick={e=>{
        const target=e.target as HTMLElement
        const ref=target.closest<HTMLElement>('[data-ref]')
        if(ref){lookup(ref.dataset.ref!);return}
        const row=target.closest<HTMLElement>('[data-row]')?.dataset.row
        if(row&&active&&!window.getSelection()?.toString())jump(active.id,local.offset+Number(row))
       }} dangerouslySetInnerHTML={markup}/>}
    {!!refs.length&&<div className="typeRefs"><h3>本节引用</h3>
     {refs.map(r=><button key={r.key} onClick={()=>lookup(r.key)}><b>[{numbers[r.key]}]</b><span>{citeInText(r)}</span><ArrowUpRight/></button>)}
    </div>}
   </div>
  </div>
  <div className="typeLegend">
   {issue&&active?<button className="typeProblem" onClick={()=>jump(active.id,local.offset+issue.line)}
       title={issue.reason}>第 {local.offset+issue.line} 行 · {issue.reason}</button>:
    <small title="点击段落即可定位编辑行">{pages===1?'即时预览 · 点击段落定位原文':'长节分段预览 · 编译含完整正文'}</small>}
   <div className="space"/>
   {active&&<button className="texFollow" aria-pressed={linked} title="编辑时，预览跟随光标" onClick={()=>{
     localStorage.setItem('tex.follow',linked?'0':'1')
     follow(!linked)
     if(!linked)requestAnimationFrame(()=>seek(true))
   }}>{linked?<Link2/>:<Unlink2/>}跟随光标</button>}
   {pages>1?<><Button label="上一段预览" disabled={!at} onClick={()=>page(at-1)}><ChevronLeft/></Button>
       {at+1} / {pages}<Button label="下一段预览" disabled={at===pages-1} onClick={()=>page(at+1)}><ChevronRight/></Button></>:<span>KaTeX</span>}
  </div>
 </>
})
