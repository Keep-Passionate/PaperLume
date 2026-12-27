import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type MouseEvent,
} from 'react'
import type { Note, Rect } from '../types'
import { asPage, clamp, collectRects, currentPage, GAP, layoutPages, pageAt, type Layout, type Size, type Zoom } from './layout'
import { errorMessage, type PdfSession, resumePdf, resumeReady, parkPdf, type OutlineItem, type PageLink } from './session'
import { joinLines, type Match, type Paragraph } from './text'
import { PageSurface } from './PageSurface'
import './pdf.css'

export type { OutlineItem, Paragraph }
export interface PdfSelection { page:number; text:string; rects:Rect[]; x:number; y:number }
export interface PdfViewProps {
  url:string; initialPage:number; zoom:Zoom; notes:Note[]; preview?:boolean; covered?:boolean; highlight?:string; passage?:{page:number;text:string}; cue?:{page:number;rects:Rect[]}
  onPage:(page:number)=>void
  onReady:(info:{pages:number;outline:OutlineItem[]})=>void
  onSelect:(s:PdfSelection|null)=>void
  onNote:(id:string)=>void
  onError:(message:string)=>void
  onSearch?:(result:{current:number;total:number;done:boolean})=>void
  onZoom?:(zoom:number)=>void
  onZoomLevel?:(zoom:number)=>void
  onScan?:(page:number,scan:boolean)=>void
  onExternalLink?:(url:string)=>void
}
export interface PdfHandle {
  width():number
  goTo(page:number,rect?:Rect):void
  search(query:string):void
  nextMatch(backwards?:boolean):void
  previewPage(page:number,signal:AbortSignal):Promise<HTMLCanvasElement|null>
  getPageText(page:number):Promise<string>
  getPageParagraphs(page:number):Promise<Paragraph[]>
  watchLine(page:number,move:(x:number,y:number)=>void):()=>void
  drawFragment(page:number,region:Rect,canvas:HTMLCanvasElement,signal:AbortSignal):Promise<boolean>
  clearSelection():void
}
interface Loaded { session:PdfSession; count:number; base:Size }
interface WindowRange { first:number; last:number; page:number }
interface Cursor { matches:Match[]; active:number; done:boolean }
const NO_NOTES:Note[]=[], NO_HITS:Match[]=[]
const EMPTY:Cursor={matches:[],active:-1,done:true}
const inside=(r:Rect,x:number,y:number)=>x>=r.x && x<=r.x+r.w && y>=r.y && y<=r.y+r.h

function byPage<T extends {page:number}>(items:T[]) {
  const map=new Map<number,T[]>()
  for (const item of items) {
    const list=map.get(item.page)
    if (!list) map.set(item.page,[item])
    else list.push(item)
  }
  return map
}

function selectionInfo(page:number,box:DOMRect,rects:Rect[],text:string):PdfSelection {
  const r=rects.find(s=>box.top+(s.y+s.h)*box.height>0) ?? rects[0]
  return { page,text,rects, x:box.left+(r.x+r.w/2)*box.width, y:box.top+r.y*box.height }
}

const DocumentView=forwardRef<PdfHandle,PdfViewProps>(function DocumentView(props,ref) {
  const root=useRef<HTMLDivElement>(null)
  const latest=useRef(props)
  latest.current=props
  const firstPage=useRef(props.initialPage)
  const request=useRef<{page:number;rect?:Rect}|null>(null)
  const anchor=useRef<{x:number;y:number}|null>(null)
  const measured=useRef(new Map<number,Size>())
  const scans=useRef(new Map<number,boolean>())
  const geometry=useRef<Layout|null>(null)
  const session=useRef<PdfSession|null>(null)
  const searchState=useRef<Cursor>(EMPTY)
  const lastPage=useRef(0)
  const pinned=useRef<{page:number;top:number}|null>(null)
  const lastZoom=useRef(0)
  const selected=useRef(false)
  const [failure,setFailure]=useState('')
  const [loaded,setLoaded]=useState<Loaded>()
  const [bounds,setBounds]=useState({width:0,height:0,dpr:1})
  const [revision,resize]=useState(0)
  const [area,setArea]=useState<WindowRange>({first:1,last:1,page:1})
  const [scan,setScan]=useState(false)
  const [prefetch,setPrefetch]=useState(false)
  const painted=useCallback(()=>{
    // Only speculate on neighbours after a real page has reached the reader.
    // Scroll events always update the visible range, even during a slow draw.
    if(!latest.current.preview)setPrefetch(true)
  },[])
  const [chosen,setChosen]=useState<PdfSelection|null>(null)
  const [cursor,setCursor]=useState<Cursor>(EMPTY)
  const [query,setQuery]=useState('')
  const groups=useMemo(()=>byPage(props.notes),[props.notes])
  const found=useMemo(()=>byPage(cursor.matches),[cursor.matches])
  const active=cursor.matches[cursor.active]

  useLayoutEffect(()=>{
    const host=root.current!
    const measure=()=>{
      const width=host.clientWidth,height=host.clientHeight,dpr=window.devicePixelRatio||1
      if (width && height) setBounds(b=>b.width===width && b.height===height && b.dpr===dpr ? b:{width,height,dpr})
    }
    measure()
    const n=firstPage.current
    const snapshot=resumeReady(props.url,n)
    if(snapshot){
      const {page,file,count}=snapshot
      const {width,height}=page.getViewport({scale:1})
      const base={width,height}
      session.current=file
      measured.current.set(n,base)
      setArea({first:n,last:n,page:n})
      setLoaded({session:file,base,count})
    }
    const observer=new ResizeObserver(measure)
    observer.observe(host)
    window.addEventListener('resize',measure)
    return ()=>{ observer.disconnect(); window.removeEventListener('resize',measure) }
  },[])

  useEffect(()=>{
    let stopped=false,delay=0
    const open=async()=>{
      const warm=!!session.current
      const file=session.current||resumePdf(props.url)
      session.current=file
      const doc=await file.document
      if (stopped) return
      const count=doc.numPages
      const n=asPage(firstPage.current,count)
      if(!warm){
        const p=await file.page(n)
        if (stopped) return
        const {width,height}=p.getViewport({scale:1})
        const base={width,height}
        measured.current.set(n,base)
        setArea({first:n,last:n,page:n})
        setLoaded({session:file,base,count})
      }
      // Prioritize the page the reader asked for. Resolving the table of
      // contents or adjacent pages concurrently can starve initial text access.
      await file.text(n).catch(()=>undefined)
      if (stopped) return
      if(latest.current.preview){
        // Parallel reading already has a second foreground PDF to decode.
        // Background neighbours can wait and this view has no chapter tree.
        delay=window.setTimeout(()=>setPrefetch(true),480)
        latest.current.onReady({pages:count,outline:[]})
        return
      }
      const outline=await file.outline().catch(()=>[])
      if (!stopped) latest.current.onReady({pages:count,outline})
    }
    open().catch(error=>{
      if (stopped) return
      const message=errorMessage(error)
      setFailure(message)
      latest.current.onError(message)
    })
    return ()=>{
      stopped=true
      clearTimeout(delay)
      const file=session.current
      session.current=null
      if(file)parkPdf(props.url,file,lastPage.current||firstPage.current)
    }
  },[props.url])

  useEffect(()=>{
    const release=()=>session.current?.releaseFrames()
    window.addEventListener('paperlume:trim',release)
    return ()=>window.removeEventListener('paperlume:trim',release)
  },[])

  const layout=useMemo(()=>loaded && bounds.width
    ? layoutPages(bounds,loaded.count,measured.current,loaded.base,props.zoom):null,
    [loaded,bounds,props.zoom,revision])

  const onSize=useCallback((page:number,size:Size)=>{
    const known=measured.current.get(page)
    if (known && known.width===size.width && known.height===size.height) return
    measured.current.set(page,size)
    const base=loaded?.base
    if (base && (size.width!==base.width || size.height!==base.height)) resize(n=>n+1)
  },[loaded])

  const onText=useCallback((page:number,value:boolean)=>{
    scans.current.set(page,value)
    if (page===lastPage.current) {
      setScan(value)
      latest.current.onScan?.(page,value)
    }
  },[])

  const clearSelection=useCallback(()=>{
    const sel=window.getSelection()
    if (sel?.anchorNode && root.current?.contains(sel.anchorNode)) sel.removeAllRanges()
    setChosen(null)
    if (selected.current) latest.current.onSelect(null)
    selected.current=false
  },[])

  const refresh=useCallback(()=>{
    const grid=geometry.current, host=root.current
    if (!grid || !host) return
    const y=host.scrollTop, h=host.clientHeight
    const first=pageAt(grid,y), last=pageAt(grid,y+h)
    const pin=pinned.current
    if (pin && (Math.abs(pin.top-y)>1 || pin.page<first || pin.page>last)) pinned.current=null
    const page=pinned.current?.page??currentPage(grid,y,h)
    setArea(old=>old.first===first && old.last===last && old.page===page ? old:{first,last,page})
    if (page!==lastPage.current) {
      lastPage.current=page
      latest.current.onPage(page)
      const value=scans.current.get(page)??false
      setScan(value)
      latest.current.onScan?.(page,value)
    }
    const zoom=grid.boxes[page-1].scale*72/96
    if (Math.abs(zoom-lastZoom.current)>.00001) {
      lastZoom.current=zoom
      latest.current.onZoomLevel?.(zoom)
    }
  },[])

  const goTo=useCallback((page:number,rect?:Rect)=>{
    const grid=geometry.current, host=root.current
    if (!grid || !host) { request.current={page,rect}; return }
    clearSelection()
    const n=asPage(page,grid.boxes.length)
    const b=grid.boxes[n-1]
    const offset=rect ? Math.max(0,b.height*rect.y-host.clientHeight*.24):0
    host.scrollTop=b.top-GAP+offset
    pinned.current={page:n,top:host.scrollTop}
    if (rect) {
      const left=b.left+b.width*rect.x, right=left+rect.w*b.width
      if (left<host.scrollLeft || right>host.scrollLeft+host.clientWidth)
        host.scrollLeft=Math.max(0,left-(host.clientWidth-Math.min(host.clientWidth,rect.w*b.width))*.5)
    } else if (b.width<host.clientWidth) host.scrollLeft=(grid.width-host.clientWidth)/2
    refresh()
  },[clearSelection,refresh])

  // A fresh passage object represents a deliberate jump, including a
  // second click on the same quotation after scrolling away.
  const passage=props.passage
  const landing=passage?.page??firstPage.current
  const handled=useRef<typeof passage|true>(undefined)
  const onTarget=useCallback((page:number,rect:Rect)=>{
    const key=passage||true
    if(handled.current===key||page!==landing)return
    handled.current=key
    // Never pull a reader back after a deliberate navigation or selection.
    const pin=pinned.current,host=root.current
    if(!pin||pin.page!==page||selected.current||!host||Math.abs(pin.top-host.scrollTop)>1)return
    goTo(page,rect)
  },[goTo,passage,landing])

  const onLink=useCallback((link:PageLink)=>{
    if (link.url) { latest.current.onExternalLink?.(link.url); return }
    const file=session.current
    if (!link.dest || !file) return
    file.destination(link.dest).then(target=>{
      if (file.stopped || session.current!==file) return
      if (target) goTo(target.page,target.rect)
      else latest.current.onError('这条文内链接没有有效的目标页。')
    }).catch(()=>{ if (session.current===file&&!file.stopped) latest.current.onError('这条文内链接无法定位。') })
  },[goTo])

  useLayoutEffect(()=>{
    const host=root.current!
    if (!layout) return
    const previous=geometry.current
    geometry.current=layout
    if (!previous) {
      const initial=request.current
      request.current=null
      host.scrollLeft=(layout.width-host.clientWidth)/2
      goTo(initial?.page??firstPage.current,initial?.rect)
    } else {
      // Keep the same paper coordinate under the user's pointer when zooming,
      // and keep reading position when the surrounding panels move.
      const pointer=anchor.current
      const point=pointer??{x:host.clientWidth/2,y:Math.min(host.clientHeight*.25,180)}
      anchor.current=null
      const i=pageAt(previous,host.scrollTop+point.y)-1
      const a=previous.boxes[i], b=layout.boxes[i]
      const y=(host.scrollTop+point.y-a.top)/a.height
      const x=(host.scrollLeft+point.x-a.left)/a.width
      host.scrollTop=host.scrollTop<=1 && !pointer ? 0 : b.top+y*b.height-point.y
      host.scrollLeft=b.left+x*b.width-point.x
      if (pinned.current && !pointer) {
        const tile=layout.boxes[pinned.current.page-1]
        if (tile.top+tile.height<=host.scrollTop || tile.top>=host.scrollTop+host.clientHeight)
          host.scrollTop=tile.top-GAP
        pinned.current.top=host.scrollTop
      }
      refresh()
    }
  },[layout,goTo,refresh])

  useEffect(()=>{
    const host=root.current!
    const wheel=(event:WheelEvent)=>{
      if ((!event.ctrlKey&&!event.metaKey) || !latest.current.onZoom) return
      event.preventDefault()
      const rect=host.getBoundingClientRect()
      const next=clamp((lastZoom.current||1)*Math.exp(-event.deltaY*(event.deltaMode ? .04 : .002)),.25,5)
      if (Math.abs(next-lastZoom.current)<.0001) return
      anchor.current={x:event.clientX-rect.left,y:event.clientY-rect.top}
      latest.current.onZoom(Math.round(next*100)/100)
    }
    host.addEventListener('wheel',wheel,{passive:false})
    return ()=>host.removeEventListener('wheel',wheel)
  },[])

  const publish=useCallback((state:Cursor)=>{
    searchState.current=state
    setCursor(state)
    latest.current.onSearch?.({current:state.active+1,total:state.matches.length,done:state.done})
  },[])
  useEffect(()=>{
    if (!loaded) return
    let stale=false
    const file=loaded.session
    file.search(query,(matches,done)=>{
      if (stale) return
      let current=searchState.current.active
      if (!matches.length) current=-1
      else if (current<0) { current=0; goTo(matches[0].page,matches[0].rect) }
      publish({matches:matches.slice(),active:current,done})
    },count=>{
      if (!stale) latest.current.onError('有 '+count+' 页无法读取文字，已跳过。')
    }).catch(()=>{ if (!stale) latest.current.onError('本次搜索未完成。') })
    return ()=>{ stale=true }
  },[loaded,query,publish,goTo])

  useImperativeHandle(ref,()=>({
    goTo, search:setQuery, clearSelection, width:()=>root.current?.clientWidth||0,
    nextMatch(backwards=false) {
      const {matches,active,done}=searchState.current
      if (!matches.length) return
      const i=(active+(backwards?-1:1)+matches.length)%matches.length
      publish({matches,active:i,done})
      goTo(matches[i].page,matches[i].rect)
    },
    async previewPage(n,signal){
      const file=session.current
      if(!file||file.stopped||signal.aborted)return null
      const page=await file.page(n)
      if(signal.aborted||file.stopped)return null
      const {width,height}=page.getViewport({scale:1})
      if(!Number.isFinite(width+height)||Math.min(width,height)<.1)return null
      const viewport=page.getViewport({scale:Math.min(282/width,342/height)})
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(viewport.width))
      canvas.height=Math.max(1,Math.round(viewport.height))
      const task=page.render({canvas,viewport})
      const stop=()=>task.cancel()
      signal.addEventListener('abort',stop,{once:true})
      try{
        await task.promise
        if(signal.aborted||file.stopped){canvas.width=0;return null}
        return canvas
      }catch{canvas.width=0;return null}
      finally{signal.removeEventListener('abort',stop)}
    },
    watchLine(page,move){
      const host=root.current
      if(!host)return ()=>{}
      let frame=0,x=-1
      const sync=()=>{
        frame=0
        const box=geometry.current?.boxes[page-1]
        if(!box||page!==lastPage.current)return
        // Follow the column under the pointer. With keyboard scrolling, keep
        // a stable margin inside the first column rather than the gutter.
        move(clamp((host.scrollLeft+(x<0?host.clientWidth*.33:x-host.getBoundingClientRect().left)-box.left)/box.width,0,1),
             clamp((host.scrollTop+host.clientHeight*.24-box.top)/box.height,0,1))
      }
      const update=()=>{if(!frame)frame=requestAnimationFrame(sync)}
      const pointer=(e:PointerEvent)=>{x=e.clientX}
      host.addEventListener('scroll',update,{passive:true})
      host.addEventListener('pointermove',pointer,{passive:true})
      return ()=>{cancelAnimationFrame(frame);host.removeEventListener('scroll',update);host.removeEventListener('pointermove',pointer)}
    },
    async drawFragment(n,region,canvas,signal){
      const file=session.current
      if(!file||file.stopped||signal.aborted||region.w<=0||region.h<=0)return false
      const page=await file.page(n)
      if(signal.aborted)return false
      const {width,height}=page.getViewport({scale:1})
      const scale=Math.min(3,1320/(width*region.w),900/(height*region.h))
      if(!Number.isFinite(scale)||scale<=0)return false
      const viewport=page.getViewport({scale})
      canvas.width=Math.ceil(viewport.width*region.w)
      canvas.height=Math.ceil(viewport.height*region.h)
      const task=page.render({canvas,viewport,transform:[1,0,0,1,-region.x*viewport.width,-region.y*viewport.height]})
      const cancel=()=>task.cancel()
      signal.addEventListener('abort',cancel,{once:true})
      try{await task.promise;return !signal.aborted}
      finally{signal.removeEventListener('abort',cancel)}
    },
    async getPageText(page) {
      if (!session.current) throw new Error('PDF 还未打开。')
      return (await session.current.text(page)).text
    },
    async getPageParagraphs(page) {
      if (!session.current) throw new Error('PDF 还未打开。')
      return (await session.current.text(page)).blocks.map(({text,rects})=>({text,rects}))
    },
  }),[goTo,clearSelection,publish])

  const choose=(item:PdfSelection,block=false)=>{
    selected.current=true
    if (block) setChosen(item)
    latest.current.onSelect(item)
  }
  const readRange=()=>{
    const selection=window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return false
    const range=selection.getRangeAt(0)
    if (!root.current?.contains(range.startContainer) || !root.current.contains(range.endContainer)) return false
    const el=range.startContainer
    const sheet=(el.nodeType===1?el as Element:el.parentElement)?.closest<HTMLElement>('.pl-sheet')
    if (!sheet) return false
    const text=selection.toString().split(/\r?\n/).reduce(joinLines,'').trim()
    if (!text) return false
    const box=sheet.getBoundingClientRect(), rects=collectRects(box,range.getClientRects())
    if (!rects.length) return false
    choose(selectionInfo(Number(sheet.dataset.page),box,rects,text))
    return true
  }
  const onMouseUp=(event:MouseEvent)=>{
    if (event.button || event.detail>1 || (event.target as Element).closest('.pl-link') || readRange()) return
    const sheet=(event.target as Element).closest<HTMLElement>('.pl-sheet')
    if (!sheet) return
    const box=sheet.getBoundingClientRect()
    const x=(event.clientX-box.left)/box.width, y=(event.clientY-box.top)/box.height
    const note=groups.get(Number(sheet.dataset.page))?.findLast(n=>n.rects.some(rect=>inside(rect,x,y)))
    if (note) latest.current.onNote(note.id)
  }
  const onDoubleClick=async(event:MouseEvent)=>{
    const span=(event.target as Element).closest<HTMLElement>('.pl-text [data-run]')
    const sheet=span?.closest<HTMLElement>('.pl-sheet')
    if (!sheet || !span || !session.current) return
    const page=Number(sheet.dataset.page), id=Number(span.dataset.run)
    const text=await session.current.text(page).catch(()=>null)
    const block=text?.byRun.get(id)
    if (!block || !sheet.isConnected || !block.rects.length) return
    window.getSelection()?.removeAllRanges()
    choose(selectionInfo(page,sheet.getBoundingClientRect(),block.rects,block.text),true)
  }

  const visiblePages:number[]=[]
  if (layout) {
    const padding=prefetch?1:0
    const lo=Math.max(1,area.first-padding), hi=Math.min(layout.boxes.length,area.last+padding)
    for (let page=lo;page<=hi;page++) visiblePages.push(page)
  }
  return <div className="pl-pdf" ref={root} role="region" aria-label="PDF 阅读区" tabIndex={props.covered?-1:0}
    onScroll={()=>{ if (selected.current) clearSelection(); refresh() }}
    onMouseDown={e=>{ if (e.button===0) clearSelection() }}
    onMouseUp={onMouseUp} onDoubleClick={onDoubleClick}
    onCopy={e=>{
      if (chosen) { e.preventDefault(); e.clipboardData.setData('text/plain',chosen.text) }
    }}
    onKeyDown={e=>{
      if(e.key==='Escape'&&selected.current&&!e.isDefaultPrevented()){
        // Consume the first Escape here. A parent listener would otherwise
        // see the just-cleared selection and navigate out of the reader.
        e.preventDefault();e.stopPropagation();clearSelection()
      }
    }}
    onKeyUp={e=>{ if (e.shiftKey && e.key.startsWith('Arrow')) readRange() }}>
    {failure ? <div className="pl-status" role="alert">{failure}</div> :
     layout && loaded ? <>
       {scan && !props.onScan && <div className="pl-scan"><span>本页无可选文字，可能是扫描件</span></div>}
       <div className="pl-scroll" style={{width:layout.width,height:layout.height}}>
         {visiblePages.map(n=><PageSurface key={n} number={n} session={loaded.session} box={layout.boxes[n-1]}
           dpr={bounds.dpr} visible={n>=area.first && n<=area.last}
           highlight={landing===n?props.highlight:undefined}
           cue={props.cue?.page===n?props.cue.rects:undefined} notes={groups.get(n)??NO_NOTES} selected={chosen?.page===n ? chosen.rects:undefined}
           matches={found.get(n)??NO_HITS} current={active?.page===n ? active:undefined}
           hasExternal={!!props.onExternalLink} onLink={onLink} onSize={onSize} onText={onText} onPaint={painted} onTarget={onTarget} />)}
       </div>
     </> : <div className="pl-status pl-loading" role="status">正在打开 PDF…</div>}
  </div>
})

export const PdfView=forwardRef<PdfHandle,PdfViewProps>(function PdfView(props,ref) {
  return <DocumentView key={props.url} {...props} ref={ref} />
})
