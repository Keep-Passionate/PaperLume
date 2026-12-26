import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowUpRight, BookOpen, Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
  CirclePlus, Crosshair, FileText, Focus, FolderTree, Highlighter, ListTree, Minus, Network,
  Pencil, Plus, Quote, RotateCcw, Search, StickyNote, Trash2, X,
} from 'lucide-react'
import { call, explain, notify } from '../bridge'
import type { Paper, Note } from '../types'
import type { OutlineItem } from '../pdf/PdfView'
import { emptyChanges, flatten, kinds, parseChanges, preview, tree, type Branch, type Changes, type Preview } from './tree'
import { fit, layout, zoomAt, type Camera, type Frame, type NodeBox } from './layout'
import './mind.css'
import { Reading } from '../catalog'
import { useDesk } from '../lab/types'
import Inquiry from './Inquiry'
import type {ReadingCache} from './readingCache'

export interface MindMapProps {
  cache?:ReadingCache; paper:Paper; outline:OutlineItem[]; notes:Note[]; pages:number; currentPage?:number
  getText:(page:number)=>Promise<string>
  goTo:(page:number,note?:Note,text?:string)=>void
  close:()=>void
}

const Icons={
  paper:BookOpen, abstract:FileText, section:Bookmark, notes:Highlighter, note:Quote, page:FileText,
  passage:Quote, manual:StickyNote, group:FolderTree,
}
const isAuto=(item:Branch)=>item.kind!=='manual'
const pageLabel=(node:Branch)=>node.page ? '第 '+node.page+(node.end && node.end!==node.page?'–'+node.end:'')+' 页':''
const textKey=(s:string)=>s.trim().normalize('NFKC').toLowerCase()

interface DiagramProps {
  frame:Frame; paper:Paper; pages:number; selected:string; matches:Set<string>; hit?:string
  activeId?:string; path:Set<string>
  select:(node:Branch)=>void; jump:(node:Branch)=>void; fold:(node:Branch)=>void
}
const Diagram=memo(function Diagram({frame,paper,pages,selected,matches,hit,activeId,path,select,jump,fold}:DiagramProps) {
  return <>
    <svg className="mm-lines" width="1" height="1" aria-hidden="true">
      {frame.curves.map(({to,path:d})=>(
        <g key={to.item.id} className={'mm-'+to.color+(path.has(to.item.id)?' mm-hot':'')+(to.depth>1?' mm-secondary':'')}>
          <path d={d}/>
          <circle cx={to.x-to.side*to.width/2} cy={to.y} r="3.8"/>
        </g>
      ))}
    </svg>
    {frame.boxes.map(box=>{
      const {item,depth,side,x,y,width,height,expanded}=box
      const Icon=Icons[item.kind]
      const hasChildren=depth>0 && item.children.length>0
      const active=selected===item.id || hit===item.id
      const chapter=item.kind==='section'&&!item.original?item.title.match(/^(\d{1,2}(?:\.\d{1,2}){0,3})[.、]?\s+(.+)$/):null
      const label=chapter?'章节 '+chapter[1]:item.kind==='note'&&!item.note?.comment?'高亮':kinds[item.kind]
      const reading=activeId===item.id
      const classes=['mm-node','mm-'+box.color,depth?'mm-branch':'mm-root',side<0?'mm-left':'mm-right',
        active?'mm-active':'',matches.has(item.id)?'mm-match':'',depth>1?'mm-deep':'',
        reading?'mm-reading':'',path.has(item.id)?'mm-route':''].join(' ')
      const style={width,height,transform:'translate('+(x-width/2)+'px,'+(y-height/2)+'px)'} as CSSProperties
      return <div key={item.id} className={classes} style={style} data-id={item.id} data-kind={item.kind}>
        <button className="mm-card" type="button" title={item.title}
          aria-label={item.title} aria-pressed={active} onClick={()=>select(item)}>
          {depth===0 ? <>
            <span className="mm-cap"><BookOpen size={16}/>论文主题<span>{pages} 页</span></span>
            <b>{item.title}</b>
            <small>{[paper.authors.split(';')[0]?.trim(),paper.year].filter(Boolean).join(' · ')||'本地文献'}</small>
          </> : <>
            <span className="mm-cap"><Icon size={14}/>{label}
              {item.original && <Pencil size={12}/>}
              {reading&&<em>当前</em>}
              {!item.page&&<span>{item.children.length?item.children.length+' 项':''}</span>}
            </span>
            <b>{chapter?.[2]??item.title}</b>
          </>}
        </button>
        {item.page&&<button className="mm-page" type="button" title={'定位'+pageLabel(item)+'原文'}
          aria-label={'查看'+pageLabel(item)+'原文 · '+item.title}
          onClick={()=>jump(item)}>{pageLabel(item)}<ArrowUpRight size={12}/></button>}
        {hasChildren && <button className="mm-fold" type="button" onClick={()=>fold(item)}
          aria-expanded={expanded} title={expanded?'收起分支':'展开 '+item.children.length+' 个节点'}
          aria-label={(expanded?'收起分支':'展开分支')+' '+item.title}>
          {expanded?<Minus size={13}/>:item.children.length}
        </button>}
      </div>
    })}
  </>
})

interface OverviewProps {
  frame:Frame; camera:Camera; width:number; height:number; active?:string
  focus:(x:number,y:number)=>void
}
function Overview({frame,camera,width,height,active,focus}:OverviewProps) {
  if (width<770 || height<450 || (frame.width*camera.zoom<=width && frame.height*camera.zoom<=height)) return null
  const x=-camera.x/camera.zoom,y=-camera.y/camera.zoom
  const w=width/camera.zoom,h=height/camera.zoom
  return <button type="button" className="mm-overview" title="点击定位到导图区域" aria-label="导图缩略导航"
    onClick={e=>{
      const svg=e.currentTarget.querySelector('svg')!
      const matrix=svg.getScreenCTM()
      if (!matrix || !e.detail) {focus(0,0);return}
      const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
      focus(point.x,point.y)
    }}>
    <svg viewBox={[frame.x-20,frame.y-20,frame.width+40,frame.height+40].join(' ')} aria-hidden="true">
      {frame.curves.map(c=><path key={c.to.item.id} d={c.path}/>)}
      {frame.boxes.map(b=><rect key={b.item.id} className={'mm-'+b.color+(active===b.item.id?' active':'')}
        x={b.x-b.width/2} y={b.y-b.height/2} width={b.width} height={b.height} rx={15}/>)}
      <rect className="mm-window" x={x} y={y} width={w} height={h} rx={16}/>
    </svg>
  </button>
}

interface Edit { mode:'rename'|'add'; value:string; page:string }

export default function MindMap(props:MindMapProps){
  const desk=useDesk()
  const {catalog}=useContext(Reading)
  const {paper,currentPage,goTo,close}=props
  const [view,choose]=useState<'paper'|'project'>()
  const linked=!!desk?.active&&desk.active.id===desk.overview?.project.id&&desk.projectPapers.some(p=>p.id===paper.id)
  const hasGuide=!!catalog[paper.id]?.jumps?.length||!!desk?.overview?.questions?.[paper.id]
  if(linked&&props.cache&&(view==='project'||(!view&&hasGuide)))return <Inquiry cache={props.cache} key={desk.active!.id} paper={paper}
    current={currentPage||paper.page} goTo={(n,text)=>goTo(n,undefined,text)} close={close} structure={()=>choose('paper')}/>
  return <Structure {...props} explore={linked&&props.cache?()=>choose('project'):undefined}/>
}

function Structure({paper,outline,notes,pages,currentPage=paper.page,getText,goTo,close,explore}:MindMapProps & {explore?:()=>void}) {
  const stage=useRef<HTMLDivElement>(null)
  const searchInput=useRef<HTMLInputElement>(null)
  const recent=useRef<{item:Branch;time:number;x:number;y:number}|null>(null)
  const drag=useRef<{id:number;x:number;y:number}|null>(null)
  const [size,setSize]=useState({width:0,height:0})
  const [camera,move]=useState<Camera>({x:0,y:0,zoom:1})
  const [manual,setManual]=useState(false)
  const [dragging,setDragging]=useState(false)
  const [selected,selectId]=useState('')
  const [deleting,confirm]=useState(false)
  const [editor,edit]=useState<Edit|null>(null)
  const [previews,setPreviews]=useState(()=>new Map<number,Preview>())
  const [changes,setChanges]=useState<Changes>(emptyChanges)
  const [loaded,ready]=useState(false)
  const [saving,setSaving]=useState(false)
  const [error,fail]=useState('')
  const [query,setQuery]=useState('')
  const [index,step]=useState(0)
  const [expanded,setExpanded]=useState(()=>new Set<string>(
    window.innerWidth<1080 ? []:outline.length>0 && outline.length<=4 ? outline.map((_,i)=>'s_'+i):
    !outline.length && pages<=4 ? Array.from({length:pages},(_,i)=>'p_'+(i+1)):[]
  ))
  const [focus,focusOn]=useState('')
  const setting='mind.'+paper.id

  useEffect(()=>{
    let alive=true
    call<string>('getSetting',{key:setting}).then(raw=>{
      if (!alive) return
      setChanges(parseChanges(raw))
      ready(true)
    }).catch(()=>{ if (alive) fail('未能读取已保存的导图，已暂停编辑以保护原有内容。') })
    return ()=>{ alive=false }
  },[setting])

  const root=useMemo(()=>tree(paper,outline,pages,notes,previews,changes),[paper,outline,pages,notes,previews,changes])
  const {nodes,parents}=useMemo(()=>flatten(root),[root])
  const chosen=nodes.get(selected)
  const needle=textKey(query)
  const result=useMemo(()=>needle?[...nodes.values()].filter(n=>
    textKey([n.title,n.original,n.body,n.note?.comment].filter(Boolean).join(' ')).includes(needle)
  ).map(n=>n.id):[],[nodes,needle])
  const matches=useMemo(()=>new Set(result),[result])
  const hit=result[index%result.length]
  const visible=useMemo(()=>{
    const open=new Set(expanded)
    let parent=parents.get(hit)
    while (parent) { open.add(parent); parent=parents.get(parent) }
    return open
  },[expanded,hit,parents])
  const frame=useMemo(()=>layout(root,visible),[root,visible])
  const activeId=useMemo(()=>{
    const index=outline.findLastIndex(item=>item.page<=currentPage)
    let target:string|undefined=index>=0?'s_'+index:'p_'+currentPage
    while (target && !frame.boxes.some(b=>b.item.id===target)) target=parents.get(target)
    return target==='root'?undefined:target
  },[currentPage,outline,frame,parents])
  const path=useMemo(()=>{
    const route=new Set<string>()
    let id:string|undefined=hit||selected||activeId
    while (id) {route.add(id);id=parents.get(id)}
    return route
  },[hit,selected,activeId,parents])

  // Load only the visible page and section sources that the reader has
  // explicitly brought into the map. Removing the map stops the queue.
  const sourcePages=useMemo(()=>{
    const wanted=new Set<number>()
    if (chosen?.page) wanted.add(chosen.page)
    for (const b of frame.boxes) {
      if (b.item.page && (b.item.kind==='page' || b.item.id.startsWith('pages_') || b.item.kind==='section' &&
          (!b.item.children.length || b.item.children.some(n=>n.kind==='passage')))) wanted.add(b.item.page)
    }
    return [...wanted].join(',')
  },[frame,chosen,outline.length])
  const cache=useRef(new Map<number,Preview>())
  useEffect(()=>{
    let alive=true
    const load=async()=>{
      for (const raw of sourcePages.split(',')) {
        const page=Number(raw)
        if (!alive || !page || cache.current.has(page)) continue
        let data:Preview
        try { data=preview(await getText(page),paper.title) }
        catch { data={title:'第 '+page+' 页',excerpts:[],failed:true} }
        if (!alive) return
        cache.current.set(page,data)
        setPreviews(new Map(cache.current))
      }
    }
    void load()
    return ()=>{ alive=false }
  },[sourcePages,getText,paper.title])

  useLayoutEffect(()=>{
    const el=stage.current!
    const measure=()=>setSize({width:el.clientWidth,height:el.clientHeight})
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])

  const reset=useCallback(()=>{
    setManual(false)
    move(fit(frame,size.width,size.height))
  },[frame,size])
  useLayoutEffect(()=>{ if (!manual && size.width) reset() },[manual,reset,size.width])
  const center=useCallback((b:NodeBox,minimum=.9)=>{
    setManual(true)
    move(p=>{
      const zoom=Math.max(minimum,p.zoom)
      return {x:size.width/2-b.x*zoom,y:(size.height-44)/2-b.y*zoom,zoom}
    })
  },[size])
  useLayoutEffect(()=>{
    if (!focus) return
    const box=frame.boxes.find(b=>b.item.id===focus)
    if (box) center(box)
    focusOn('')
  },[center,focus,frame])
  useEffect(()=>{ if (hit) focusOn(hit) },[hit])
  useEffect(()=>{
    const el=stage.current!
    let finish:number|undefined
    const wheel=(e:WheelEvent)=>{
      e.preventDefault()
      el.classList.add('mm-zooming')
      window.clearTimeout(finish)
      finish=window.setTimeout(()=>el.classList.remove('mm-zooming'),140)
      const rect=el.getBoundingClientRect()
      setManual(true)
      move(p=>zoomAt(p,e.clientX-rect.left,e.clientY-rect.top,p.zoom*Math.exp(-e.deltaY*(e.deltaMode ? .055:.0016))))
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>{ window.clearTimeout(finish); el.removeEventListener('wheel',wheel) }
  },[])

  const select=useCallback((item?:Branch)=>{
    confirm(false)
    edit(null)
    selectId(item?.id||'')
  },[])
  const jump=useCallback((item:Branch)=>{
    if (item.page) goTo(item.page,item.note)
  },[goTo])
  const fold=useCallback((item:Branch)=>{
    setExpanded(prev=>{
      const next=new Set(prev)
      if (next.has(item.id)) next.delete(item.id)
      else next.add(item.id)
      return next
    })
  },[])
  const next=(direction:number)=>{
    if (result.length<=1) { if (hit) focusOn(hit); return }
    step(i=>(i+direction+result.length)%result.length)
  }
  const adjust=(delta:number)=>{
    setManual(true)
    move(p=>zoomAt(p,size.width/2,(size.height-40)/2,delta?p.zoom*delta:1))
  }
  const add=(item:Branch)=>{
    select(item)
    edit({mode:'add',value:'',page:item.page?String(item.page):''})
  }
  const save=async(data:Changes,selectedId:string)=>{
    if (saving || !loaded) return
    setSaving(true)
    try {
      const value=JSON.stringify(data)
      if (value.length>2*1024*1024) throw Error('个人导图内容已达到本地存储上限。')
      await call('setting',{key:setting,value})
      setChanges(data)
      selectId(selectedId)
      edit(null)
      confirm(false)
      notify('导图已保存到本地')
    } catch (err) { notify(explain(err)) }
    finally { setSaving(false) }
  }
  const submit=async(e:FormEvent)=>{
    e.preventDefault()
    if (!editor || !chosen || !editor.value.trim()) return
    const title=editor.value.trim(), page=Number(editor.page)||undefined
    if (editor.mode==='add') {
      const id='m_'+crypto.randomUUID()
      const next=new Set(expanded)
      next.add(chosen.id)
      setExpanded(next)
      await save({...changes,nodes:[...changes.nodes,{id,title,page,parent:chosen.id}]},id)
      focusOn(id)
    } else if (chosen.kind==='manual') {
      await save({...changes,nodes:changes.nodes.map(n=>n.id===chosen.id?{...n,title,page}:n)},chosen.id)
    } else {
      await save({...changes,names:{...changes.names,[chosen.id]:title}},chosen.id)
    }
  }
  const undoName=()=>{
    if (!chosen) return
    const names={...changes.names}
    delete names[chosen.id]
    void save({...changes,names},chosen.id)
  }
  const remove=()=>{
    if (!chosen || chosen.kind!=='manual') return
    if (!deleting) { confirm(true); return }
    const parent=parents.get(chosen.id)||'root'
    const rest=changes.nodes.filter(n=>n.id!==chosen.id).map(n=>n.parent===chosen.id?{...n,parent}:n)
    void save({...changes,nodes:rest},parent)
  }

  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if ((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='f') {
        e.preventDefault()
        searchInput.current?.focus()
        searchInput.current?.select()
      } else if (e.key==='Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (editor) edit(null)
        else if (query) setQuery('')
        else if (chosen) select()
        else close()
      }
    }
    window.addEventListener('keydown',key,true)
    return ()=>window.removeEventListener('keydown',key,true)
  },[editor,query,chosen,close,select])

  const startDrag=(e:ReactPointerEvent<HTMLDivElement>)=>{
    if (e.button!==0 || (e.target as Element).closest('button,input,.mm-controls')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={id:e.pointerId,x:e.clientX-camera.x,y:e.clientY-camera.y}
    setDragging(true)
  }
  const pan=(e:ReactPointerEvent<HTMLDivElement>)=>{
    const current=drag.current
    if (current?.id!==e.pointerId) return
    setManual(true)
    move(p=>({...p,x:e.clientX-current.x,y:e.clientY-current.y}))
  }
  const expandable=frame.boxes.filter(b=>b.depth && !b.expanded && b.item.children.length)
  const canExpand=expandable.length>0 && frame.boxes.length+expandable[0].item.children.length<=100
  const revealLevel=()=>{
    if (!canExpand) {setExpanded(new Set());setQuery('')}
    else {
      const next=new Set(expanded)
      let count=frame.boxes.length
      for (const b of expandable) {
        if (count+b.item.children.length>100) break
        next.add(b.item.id)
        count+=b.item.children.length
      }
      if (next.size===expanded.size) {
        notify('导图较大，请在需要查看的分支上单独展开。')
        return
      }
      setExpanded(next)
    }
    setManual(false)
  }
  const source=chosen?.page?previews.get(chosen.page):undefined
  const editable=loaded && !saving
  const isManual=chosen?.kind==='manual'
  const descriptor=chosen?.kind==='paper'?[paper.authors,[paper.venue,paper.year].filter(Boolean).join(' · '),paper.doi||paper.arxiv].filter(Boolean).join('\n'):
    chosen?.kind==='note'?chosen.note?.text:chosen?.kind==='passage'?chosen.body:
    chosen?.body || source?.excerpts[0] || (source?.failed?'无法读取本页文字，请查看原文。':source?.missing?'这一页没有可选文字。':source?.title)
  // The detail panel is immediate: after the first click the selected card
  // can move away from the cursor. Keep a short, location-bound click target.
  return <div className="mm" onClickCapture={e=>{
    const last=recent.current
    recent.current=null
    if (e.detail===0 || e.button!==0) return
    if (last && e.timeStamp-last.time<420 && Math.hypot(last.x-e.clientX,last.y-e.clientY)<5) {
      e.stopPropagation()
      jump(last.item)
      return
    }
    const card=(e.target as Element).closest('.mm-card')
    const id=card?.parentElement?.dataset.id
    const item=id?nodes.get(id):undefined
    if (item?.page) recent.current={item,time:e.timeStamp,x:e.clientX,y:e.clientY}
  }}>
    <div className="mm-head">
      <span className="mm-title"><Network size={18}/>思维导图</span>
      {explore&&<div className="iqTabs">
        <button aria-pressed="false" disabled={!!editor||saving} title={editor?'请先保存或取消节点编辑':'切换至项目研究问题'} onClick={explore}>研究脉络</button>
        <button aria-pressed="true">原文结构</button>
      </div>}
      <span className="mm-info">{outline.length?outline.length+' 个目录项':'按页整理'}{notes.length?' · '+notes.length+' 条批注':''}</span>
      <div className="mm-find">
        <Search size={15}/>
        <input ref={searchInput} placeholder="搜索节点" aria-label="搜索节点" value={query}
          onChange={e=>{setQuery(e.target.value);step(0)}} onKeyDown={e=>{if(e.key==='Enter') next(e.shiftKey?-1:1)}}/>
        {needle ? <>
          <small>{hit?index%result.length+1:0}/{result.length}</small>
          <button aria-label="上个匹配" disabled={!hit} onClick={()=>next(-1)}><ChevronUp/></button>
          <button aria-label="下个匹配" disabled={!hit} onClick={()=>next(1)}><ChevronDown/></button>
          <button aria-label="清空搜索" onClick={()=>setQuery('')}><X/></button>
        </> : <kbd>Ctrl F</kbd>}
      </div>
      <button className="mm-head-btn" onClick={revealLevel} disabled={!expanded.size&&!expandable.length}>
        <ListTree/>{canExpand?'展开一层':'全部收起'}
      </button>
      <button className="mm-head-btn" disabled={!editable} onClick={()=>add(chosen||root)}>
        <CirclePlus/>新增节点
      </button>
      <button className="mm-head-btn mm-return" onClick={close}><ChevronLeft/>返回阅读</button>
    </div>
    {error&&<div className="mm-warning" role="alert">{error}</div>}
    <div className="mm-body">
      <div ref={stage} className={'mm-stage'+(dragging?' mm-moving':'')} role="region" aria-label="思维导图画布"
        onPointerDown={startDrag} onPointerMove={pan} onLostPointerCapture={()=>{drag.current=null;setDragging(false)}}>
        <div className="mm-world" style={{transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+camera.zoom+')'}}>
          <Diagram frame={frame} paper={paper} pages={pages} selected={selected} matches={matches} hit={hit}
            activeId={activeId} path={path}
            select={select} jump={jump} fold={fold}/>
        </div>
        <Overview frame={frame} camera={camera} width={size.width} height={size.height} active={selected||activeId}
          focus={(x,y)=>{setManual(true);move(p=>({...p,x:size.width/2-x*p.zoom,y:size.height/2-y*p.zoom}))}}/>
        <div className="mm-controls">
          <button title="缩小" aria-label="缩小导图" onClick={()=>adjust(1/1.18)}><Minus/></button>
          <button title="恢复 100%" className="mm-zoom" onClick={()=>adjust(0)}>{Math.round(camera.zoom*100)}%</button>
          <button title="放大" aria-label="放大导图" onClick={()=>adjust(1.18)}><Plus/></button>
          <i/>
          <button title="适应窗口" aria-label="导图适应窗口" onClick={reset}><Focus/></button>
          <button title="主题居中" aria-label="主题居中" onClick={()=>center(frame.boxes[0])}><Crosshair/></button>
        </div>
        <div className="mm-tip">拖动画布漫游 · 滚轮缩放 · 双击定位原文</div>
      </div>
      {chosen&&<aside className="mm-side" aria-label="节点详情">
        <div className="mm-sidehead">
          <span>{kinds[chosen.kind]}</span><small>{pageLabel(chosen)}</small>
          <button title="关闭详情" aria-label="关闭节点详情" onClick={()=>select()}><X/></button>
        </div>
        <div className="mm-content">
          {editor?<form onSubmit={submit}>
            <label>{editor.mode==='add'?'新增子节点':isManual?'编辑节点':'自定义节点名称'}
              <textarea autoFocus rows={5} maxLength={500} required placeholder="写下想法、疑问或关联线索" value={editor.value}
                onChange={e=>edit({...editor,value:e.target.value})}/>
            </label>
            {(editor.mode==='add'||isManual)&&<label>关联页码（可选）
              <input type="number" min={1} max={pages} step={1} value={editor.page}
                onChange={e=>edit({...editor,page:e.target.value})}/>
            </label>}
            <div className="mm-actions">
              <button type="button" disabled={saving} onClick={()=>edit(null)}>取消</button>
              <button className="mm-solid" type="submit" disabled={!editable||!editor.value.trim()}><Check/>保存节点</button>
            </div>
          </form>:<>
            <h3>{chosen.title}</h3>
            {chosen.original&&<p className="mm-original">原名称 · {chosen.original}</p>}
            <div className="mm-actions">
              <button disabled={!editable} onClick={()=>edit({mode:'rename',value:chosen.title,page:chosen.page?String(chosen.page):''})}>
                <Pencil/>{isAuto(chosen)?'改名':'编辑'}
              </button>
              <button disabled={!editable} onClick={()=>add(chosen)}><Plus/>子节点</button>
              {chosen.original&&<button disabled={!editable} onClick={undoName}><RotateCcw/>还原</button>}
              {isManual&&<button className="mm-remove" disabled={!editable} onClick={remove}>
                <Trash2/>{deleting?'确认删除':'删除'}
              </button>}
            </div>
            {deleting&&chosen.children.length>0&&<p className="mm-original">下级节点将保留在上一级。</p>}
            {descriptor&&descriptor!==chosen.title&&descriptor!==chosen.original&&<>
              <h4>{chosen.kind==='paper'?'书目信息':chosen.kind==='abstract'?'书目摘要':chosen.kind==='note'?'选中原文':'本页摘录'}</h4>
              <blockquote>{descriptor}</blockquote>
            </>}
            {!!chosen.children.length&&<>
              <h4>子节点 · {chosen.children.length}</h4>
              {chosen.children.map(child=><button key={child.id} className="mm-child" onClick={()=>{
                setExpanded(new Set([...expanded,chosen.id]))
                select(child)
                focusOn(child.id)
              }}><span>{child.title}</span><ChevronRight/></button>)}
            </>}
          </>}
        </div>
        {!editor && chosen.page && <button className="mm-open mm-solid" onClick={()=>jump(chosen)}>
          {chosen.note?'查看原文批注':'定位第 '+chosen.page+' 页'}<ArrowUpRight/>
        </button>}
      </aside>}
    </div>
  </div>
}
