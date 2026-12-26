import {useEffect,useMemo,useRef,useState,type RefObject,type PointerEvent} from 'react'
import type {PdfHandle,OutlineItem} from './pdf/PdfView'
import type {Guide} from './catalog'
import type {Note} from './types'

interface Props{
 pdf:RefObject<PdfHandle|null>;page:number;pages:number;guide?:Guide;notes:Note[];outline:OutlineItem[];go:(page:number)=>void
}

// A hover has no side effects on the document. Only a committed pointer or
// keyboard gesture advances the reader or updates its saved position.
export function PageTrail({pdf,page,pages,guide,notes,outline,go}:Props){
 const [hover,show]=useState(0),[holding,hold]=useState(false)
 const output=useRef<HTMLDivElement>(null)
 const cache=useRef(new Map<number,HTMLCanvasElement>())
 const marks=useMemo(()=>{
  const tags=new Map<number,string>()
  for(const note of notes){
    if(!tags.has(note.page))tags.set(note.page,note.comment||note.text||'本页有批注')
  }
  for(const jump of guide?.jumps||[])tags.set(jump.page,jump.comment)
  return tags
 },[notes,guide])
 const description=useMemo(()=>{
  if(!hover)return ''
  if(marks.has(hover))return marks.get(hover)
  let active:OutlineItem|undefined
  for(const item of outline)if(item.page<=hover&&(!active||item.page>=active.page))active=item
  return active?.title
 },[hover,marks,outline])
 useEffect(()=>{
   if(!hover||!output.current)return
   const container=output.current
   container.replaceChildren()
   const cached=cache.current.get(hover)
   if(cached){container.replaceChildren(cached);return}
   const controller=new AbortController()
   // Never render all the pages that the cursor crosses on the way.
   const timer=window.setTimeout(async()=>{
     const frame=await pdf.current?.previewPage(hover,controller.signal).catch(()=>null)
     if(!frame||controller.signal.aborted)return
     container.replaceChildren(frame)
     const slots=cache.current
     slots.set(hover,frame)
     if(slots.size>6){
       const first=slots.keys().next().value!
       slots.get(first)!.width=0;slots.delete(first)
     }
   },70)
   return ()=>{clearTimeout(timer);controller.abort()}
 },[hover,pdf])
 useEffect(()=>()=>{for(const c of cache.current.values())c.width=0;cache.current.clear()},[])
 const within=(v:number)=>Math.max(1,Math.min(pages,v))
 const point=(e:PointerEvent<HTMLDivElement>)=>{
   const rect=e.currentTarget.getBoundingClientRect()
   return within(1+Math.floor((e.clientX-rect.left)*pages/Math.max(1,rect.width)))
 }
 const position=(n:number)=>(n-.5)*100/pages+'%'
 return <div className={'pageTrail '+(holding?'holding':'')} role="slider" tabIndex={0} aria-label="浏览和跳转 PDF 页码"
  aria-valuemin={1} aria-valuemax={pages} aria-valuenow={holding&&hover?hover:page}
  aria-valuetext={'第 '+(holding&&hover?hover:page)+' 页，共 '+pages+' 页'}
  onPointerMove={e=>{if(e.isPrimary)show(point(e))}}
  onPointerLeave={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))show(0)}}
  onPointerDown={e=>{
    if(e.button!==0||!e.isPrimary)return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    hold(true);show(point(e))
  }}
  onPointerUp={e=>{
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    e.currentTarget.releasePointerCapture(e.pointerId)
    hold(false);show(0);go(point(e))
  }}
  onLostPointerCapture={()=>{hold(false);show(0)}}
  onBlur={()=>show(0)}
  onKeyDown={e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return
    const target:Record<string,number>={Home:1,End:pages,ArrowLeft:page-1,ArrowRight:page+1,ArrowUp:page+1,ArrowDown:page-1,PageUp:page-5,PageDown:page+5}
    if(Object.hasOwn(target,e.key)){e.preventDefault();e.stopPropagation();const n=within(target[e.key]);go(n);show(n)}
    if(e.key==='Escape'&&hover){e.stopPropagation();e.preventDefault();show(0)}
  }}>
   <div className="trailLine">
    <i className="reader-progress" style={{transform:'scaleX('+page/pages+')'}}/>
    {Array.from(marks.keys()).filter(n=>n>0&&n<=pages).slice(0,250).map(n=>
      <i className={'trailMark '+(guide?.jumps?.some(j=>j.page===n)?'guided':'')} key={n} style={{left:position(n)}}/>)}
   </div>
   {hover>0&&<><i className="trailPoint" style={{left:position(hover)}}/>
    <div aria-hidden className="trailPreview" style={{left:'clamp(94px,'+position(hover)+',100% - 94px)'}}>
      <div ref={output} className="trailSheet"/>
      <b>第 {hover} 页 <span>/ {pages}</span></b>
      {description&&<p>{description}</p>}
    </div></>}
 </div>
}
