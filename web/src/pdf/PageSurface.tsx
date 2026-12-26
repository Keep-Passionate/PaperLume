import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { TextLayer, type PDFPageProxy } from 'pdfjs-dist'
import type { Note, Rect } from '../types'
import { collectRects, rectStyle, type Box, type Size } from './layout'
import { linksFor, type PageLink, type PdfSession } from './session'
import type { Match, PageText } from './text'

interface SurfaceProps {
  session:PdfSession
  number:number
  box:Box
  visible:boolean
  dpr:number
  hasExternal:boolean
  notes:Note[]
  selected?:Rect[]
  matches:Match[]
  current?:Match
  onSize:(page:number,size:Size)=>void
  onText:(page:number,scan:boolean)=>void
  onLink:(link:PageLink)=>void
}

// Text geometry is scale-independent. Reuse only a detached, unmodified
// layer bound to exactly the same page content. Page disposal also frees it.
const readyText=new WeakMap<PageText,{el:HTMLDivElement;spans:HTMLElement[]}>()

function Text({page, index, matches, current}:{page:PDFPageProxy; index:PageText; matches:Match[]; current?:Match}) {
  const holder=useRef<HTMLDivElement>(null)
  const [spans,setSpans]=useState<HTMLElement[]>([])
  const [hits,setHits]=useState<{rect:Rect;active:boolean}[]>([])
  const [failed,setFailed]=useState(false)
  useLayoutEffect(()=>{
    const reuse=readyText.get(index)
    if(reuse&&!reuse.el.isConnected){
      readyText.delete(index)
      holder.current!.replaceChildren(reuse.el)
      setSpans(reuse.spans)
      return ()=>{reuse.el.remove();readyText.set(index,reuse)}
    }
    // This is an already resolved TextContent object, not a network stream.
    // Build in isolation and attach atomically. Cancelling PDF.js mid-pump
    // can leave a scheduled read() targeting a disposed reader on fast swaps.
    const el=document.createElement('div')
    el.className='pl-text'
    const layer=new TextLayer({textContentSource:index.raw,container:el,viewport:page.getViewport({scale:1})})
    let stopped=false,complete=false
    layer.render().then(()=>{
      if (stopped) return
      layer.textDivs.forEach((div,id)=>div.dataset.run=String(id))
      holder.current!.replaceChildren(el)
      complete=true
      setSpans(layer.textDivs)
    }).catch(()=>{ if (!stopped) setFailed(true) })
    return ()=>{
      stopped=true
      el.remove()
      if(complete&&layer.textDivs.length<3000)readyText.set(index,{el,spans:layer.textDivs})
    }
  },[page,index])
  useLayoutEffect(()=>{
    if (!spans.length || !matches.length) { setHits(prev=>prev.length?[]:prev); return }
    const box=holder.current!.parentElement!.getBoundingClientRect()
    const range=document.createRange()
    const result:{rect:Rect;active:boolean}[]=[]
    for (const match of matches) {
      const fragments:DOMRect[]=[]
      for (const part of match.spans) {
        const node=spans[part.id]?.firstChild
        if (!node) continue
        range.setStart(node,part.from)
        range.setEnd(node,part.to)
        fragments.push(...range.getClientRects())
      }
      for (const rect of collectRects(box,fragments)) result.push({rect,active:match===current})
    }
    setHits(result)
  },[spans,matches,current])
  return <>
    <div ref={holder} />
    {hits.map(({rect,active},i)=><i key={i} className={'pl-hit'+(active?' pl-hit-active':'')} style={rectStyle(rect)} />)}
    {failed && <span className="pl-page-error">此页无法选择文字</span>}
  </>
}

function Sheet({session,page,scale,dpr,visible,report}:{session:PdfSession;page:PDFPageProxy;scale:number;dpr:number;visible:boolean;report:(value:boolean)=>void}) {
  const holder=useRef<HTMLDivElement>(null)
  const current=useRef<{key:string;canvas:HTMLCanvasElement}|null>(null)
  const foreground=useRef(visible)
  foreground.current=visible
  useLayoutEffect(()=>{
    const el=holder.current!
    return ()=>{
      if (current.current) {
        const frame=current.current
        el.replaceChildren()
        session.storeFrame(frame.key,frame.canvas)
        current.current=null
      }
    }
  },[session,page])
  useLayoutEffect(()=>{
    const view=page.getViewport({scale})
    const device=Math.min(dpr,8192/Math.max(view.width,view.height),Math.sqrt(9_000_000/(view.width*view.height)))
    const width=Math.max(1,Math.floor(view.width*device)), height=Math.max(1,Math.floor(view.height*device))
    const key=[page.pageNumber,width,height].join('/')
    if (current.current?.key===key) return
    const display=(canvas:HTMLCanvasElement)=>{
      holder.current!.replaceChildren(canvas)
      if (current.current) current.current.canvas.width=0
      current.current={key,canvas}
      report(false)
    }
    const cached=session.takeFrame(key)
    if (cached) { display(cached); return }
    const canvas=document.createElement('canvas')
    canvas.width=width
    canvas.height=height
    let stopped=false
    const task=page.render({
      viewport:view,canvas,
      transform:[width/view.width,0,0,height/view.height,0,0],
    })
    let start=performance.now()
    task.onContinue=(resume:()=>void)=>{
      if (foreground.current && performance.now()-start<10) resume()
      else requestAnimationFrame(()=>{
        if (!stopped) { start=performance.now(); resume() }
      })
    }
    task.promise.then(()=>{
      if (!stopped) display(canvas)
      else canvas.width=0
    }).catch(()=>{
      canvas.width=0
      if (!stopped) report(true)
    })
    return ()=>{ stopped=true; task.cancel() }
  },[page,session,scale,dpr,report])
  return <div ref={holder} className="pl-raster" aria-hidden="true" />
}

export const PageSurface=memo(function PageSurface({
  session, number, box, visible, dpr, notes, matches, current, selected,
  onSize, onText, onLink, hasExternal,
}:SurfaceProps) {
  const [page,setPage]=useState<PDFPageProxy>()
  const [index,setIndex]=useState<PageText>()
  const [failed,setFailed]=useState(false)
  const [links,setLinks]=useState<PageLink[]>([])
  const [loading,setLoading]=useState(false)
  useEffect(()=>{
    if (visible || loading) return
    // Resolve neighbouring pages after the visible page has a rendering head start.
    const frame=requestAnimationFrame(()=>setLoading(true))
    return ()=>cancelAnimationFrame(frame)
  },[visible,loading])
  const needed=visible||loading||!!page
  useEffect(()=>{
    if (!needed) return
    let stopped=false, pdf:PDFPageProxy|undefined
    session.page(number).then(p=>{
      if (stopped) return
      pdf=p
      const {width,height}=p.getViewport({scale:1})
      onSize(number,{width,height})
      setPage(p)
      session.text(number).then(text=>{
        if (stopped) return
        setIndex(text)
        onText(number,!text.text.trim())
      }).catch(()=>{ if (!stopped) onText(number,true) }).then(()=>{
        if (!stopped) linksFor(p).then(items=>{ if (!stopped && items.length) setLinks(items) }).catch(()=>{})
      })
    }).catch(()=>{ if (!stopped) setFailed(true) })
    return ()=>{ stopped=true; pdf?.cleanup() }
  },[session,number,onSize,onText,needed])
  const {left,top,width,height,scale}=box
  return <section className="pl-sheet" data-page={number} aria-label={'第 '+number+' 页'}
    style={{left,top,width,height,'--total-scale-factor':scale*(page?.userUnit||1)} as CSSProperties}>
    {page && <Sheet session={session} page={page} scale={scale} dpr={dpr} visible={visible} report={setFailed} />}
    {failed && <div className="pl-page-error" role="alert">第 {number} 页无法显示</div>}
    {notes.flatMap(note=>note.rects.map((rect,i)=>
      <i key={note.id+'-'+i} className="pl-note" data-note={note.id}
        style={{...rectStyle(rect),backgroundColor:note.color || '#facc15'}} />))}
    {selected?.map((rect,i)=><i key={i} className="pl-chosen" style={rectStyle(rect)} />)}
    {index && page && <Text page={page} index={index} matches={matches} current={current} />}
    {links.map((link,i)=>{
      if (link.url && !hasExternal) return null
      const title=link.url||'跳转到文内引用'
      return <button type="button" key={i} className="pl-link" aria-label={title} title={title}
        style={rectStyle(link.rect)} onClick={()=>onLink(link)} />
    })}
  </section>
})
