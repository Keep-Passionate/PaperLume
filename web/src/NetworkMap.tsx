import {memo,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type PointerEvent as DragEvent,type KeyboardEvent,type ReactNode} from 'react'
import {ArrowRight,BookOpen,ChevronLeft,ChevronRight,FileText,Focus,GitFork,Maximize,Minus,Plus,Route} from 'lucide-react'
import type {Paper} from './types'
import {Reading,short,citation,type Catalog,type Edge} from './catalog'
import {Button} from './ui'
import './network.css'

interface Props {
  papers:Paper[]; edges:Edge[]; current:Paper; scope?:string
  select:(id:string)=>void; follow:()=>void; read:()=>void;connect?:()=>void
}
type Point={x:number;y:number}
type Camera=Point & {zoom:number}
type Vertex={paper:Paper;name:string;incoming:number;outgoing:number;comparisons:number;index:number;neighbors:Set<string>}
type Placed=Vertex & Point & {r:number;caption:string;labelWidth:number}
type Size={width:number;height:number}
const PAGE=48, MAX_EDGES=180
const HOME:Camera={x:0,y:0,zoom:1}
const clamp=(n:number,a:number,b:number)=>Math.min(b,Math.max(a,n))

// Traverse each component in breadth-first order. Each paper belongs to one page,
// including isolated papers. Page and layout are independent of the active node.
function indexGraph(papers:Paper[],edges:Edge[],catalog:Catalog){
  const nodes=new Map<string,Vertex>()
  for(const paper of papers){
    if(!paper.deletedAt)nodes.set(paper.id,{paper,name:short(paper,catalog),incoming:0,outgoing:0,comparisons:0,index:0,neighbors:new Set()})
  }
  const valid:Edge[]=[]
  for(const e of edges){
    const a=nodes.get(e.from),b=nodes.get(e.to)
    if(!a||!b||a===b||e.origin==='candidate')continue
    if(e.kind==='cite'){a.outgoing++;b.incoming++}
    else if(e.kind==='compare'){a.comparisons++;b.comparisons++}
    else continue
    a.neighbors.add(e.to);b.neighbors.add(e.from)
    valid.push(e)
  }
  const order=(a:Vertex,b:Vertex)=>b.neighbors.size-a.neighbors.size||b.incoming-a.incoming||
    (catalog[a.paper.id]?.rank??Infinity)-(catalog[b.paper.id]?.rank??Infinity)||
    a.name.localeCompare(b.name,'zh-CN')||a.paper.id.localeCompare(b.paper.id)
  const sorted:Vertex[]=[],seen=new Set<Vertex>()
  function append(item:Vertex){
    if(seen.has(item))return
    seen.add(item);item.index=sorted.length;sorted.push(item)
  }
  for(const first of [...nodes.values()].sort(order)){
    if(seen.has(first))continue
    const start=sorted.length
    append(first)
    for(let i=start;i<sorted.length;i++){
      const next:Vertex[]=[]
      for(const id of sorted[i].neighbors){const item=nodes.get(id)!;if(!seen.has(item))next.push(item)}
      next.sort(order).forEach(append)
    }
  }
  const pages=Array.from({length:Math.ceil(sorted.length/PAGE)},(_,i)=>({items:sorted.slice(i*PAGE,(i+1)*PAGE),edges:[] as Edge[]}))
  for(const e of valid){
    const from=Math.floor(nodes.get(e.from)!.index/PAGE)
    if(from===Math.floor(nodes.get(e.to)!.index/PAGE))pages[from].edges.push(e)
  }
  return {nodes,pages}
}

function compactLabel(ctx:CanvasRenderingContext2D|null,name:string,limit:number){
  const text=name.trim().replace(/\s+/g,' ')||'无题名'
  const measure=(s:string)=>ctx?.measureText(s).width??s.length*8
  if(text.length<50&&measure(text)<=limit)return text
  let result=''
  for(const c of text){
    if(measure(result+c+'…')>limit)break
    result+=c
  }
  return result+'…'
}

// A staggered lattice keeps captions separate. Place highly connected papers near
// one another, then swap neighboring assignments to shorten links. Fixed passes
// bound the work, with no background physics simulation or random start points.
function layout(items:Vertex[],size:Size){
  const n=items.length
  const width=size.width,height=size.height
  const rows=clamp(Math.round(Math.sqrt(n*height/width*1.4)),1,n)
  const columns=Math.ceil(n/rows)
  const dx=width/(columns+.24),dy=height/rows
  const grid:Point[]=[]
  for(let j=0;j<rows;j++){
    const count=Math.round(n*(j+1)/rows)-Math.round(n*j/rows)
    const stagger=rows>1&&count>1?(j%2?.105:-.105):0
    for(let i=0;i<count;i++)grid.push({x:width/2+dx*(i-(count-1)/2+stagger),y:dy*(j+.5)-7})
  }
  const dist=(a:Point,b:Point)=>Math.hypot((a.x-b.x)/dx,(a.y-b.y)/dy)
  const center={x:width/2,y:height/2}
  const free=grid.slice(),positions=new Map<string,Point>()
  const here=new Set(items.map(it=>it.paper.id))
  const local=new Map(items.map(it=>[it,[...it.neighbors].filter(id=>here.has(id))]))
  const attraction=(item:Vertex,p:Point,skip='')=>{
    const neighbors=local.get(item)!
    let cost=.08*neighbors.length*dist(center,p)
    for(const id of neighbors){
      const other=positions.get(id)
      if(other&&id!==skip)cost+=dist(p,other)**1.5
    }
    return cost
  }
  for(const item of items){
    let best=0,value=Infinity
    for(let i=0;i<free.length;i++){
      const cost=attraction(item,free[i])
      if(cost<value){best=i;value=cost}
    }
    positions.set(item.paper.id,free.splice(best,1)[0])
  }
  for(let pass=0;pass<3;pass++){
    let changed=false
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      const a=items[i],b=items[j],x=positions.get(a.paper.id)!,y=positions.get(b.paper.id)!
      const score=(p:Point,q:Point)=>attraction(a,p,b.paper.id)+attraction(b,q,a.paper.id)
      if(score(y,x)+.001<score(x,y)){
        positions.set(a.paper.id,y);positions.set(b.paper.id,x);changed=true
      }
    }
    if(!changed)break
  }
  // Spend a fixed extra pass on crossings only for modest graphs. A swap is
  // accepted only when it removes crossings without greatly lengthening links.
  const segments:[string,string][]=[]
  for(const [item,neighbors] of local){
    for(const key of neighbors)if(key>item.paper.id)segments.push([item.paper.id,key])
  }
  if(n<=30&&segments.length<=54){
    const side=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
    const crossings=(a:string,b:string)=>{
      let count=0
      for(let i=0;i<segments.length;i++){
        const [u,v]=segments[i]
        if(u!==a&&u!==b&&v!==a&&v!==b)continue
        const p=positions.get(u)!,q=positions.get(v)!
        for(let j=0;j<segments.length;j++){
          const [s,t]=segments[j]
          if(s===u||s===v||t===u||t===v||j<i&&(s===a||s===b||t===a||t===b))continue
          const r=positions.get(s)!,z=positions.get(t)!
          if(side(p,q,r)*side(p,q,z)<0&&side(r,z,p)*side(r,z,q)<0)count++
        }
      }
      return count
    }
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      const a=items[i],b=items[j],u=a.paper.id,v=b.paper.id,x=positions.get(u)!,y=positions.get(v)!
      const delta=attraction(a,y,v)+attraction(b,x,u)-attraction(a,x,v)-attraction(b,y,u)
      if(delta>3.5)continue
      const before=crossings(u,v)
      if(!before)continue
      positions.set(u,y);positions.set(v,x)
      const saved=before-crossings(u,v)
      if(saved<=0||delta>saved*1.7){positions.set(u,x);positions.set(v,y)}
    }
  }
  const ctx=document.createElement('canvas').getContext('2d')
  if(ctx)ctx.font='600 13px "Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI",sans-serif'
  const result=new Map<string,Placed>()
  for(const item of items){
    const p=positions.get(item.paper.id)!
    let sx=0,sy=0,k=0
    for(const neighbor of local.get(item)!){
      const dest=positions.get(neighbor)
      if(dest){sx+=dest.x-p.x;sy+=dest.y-p.y;k++}
    }
    const x=p.x+(k?clamp(sx/k*.14,-dx*.10,dx*.10):0)
    const r=Math.min(9+Math.sqrt(item.incoming)*4,21,dy*.19,dx*.20)
    const y=clamp(p.y+(k?clamp(sy/k*.13,-dy*.12,dy*.12):0),r+9,height-r-29)
    const caption=compactLabel(ctx,item.name,Math.max(29,Math.min(164,dx*.82-12)))
    result.set(item.paper.id,{...item,x,y,r,caption,labelWidth:ctx?.measureText(caption).width??caption.length*8})
  }
  return result
}

// Prefer short arcs. On crowded paths try offsets in both directions, avoiding
// intermediate nodes and their captions. Compute paths once per layout, never on pan.
function route(a:Placed,b:Placed,compare:boolean,obstacles:Placed[]){
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.max(1,Math.hypot(dx,dy))
  const bend=Math.min(38,len*.107)*(compare?-1.65:1)
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2}
  let center=mid,best=Infinity
  for(const offset of [bend,-bend,40,-40,70,-70,110,-110,150,-150]){
    if(Math.abs(offset)>len*.63)continue
    let score=Math.abs(offset-bend)*.09
    const x=mid.x-dy*offset/len,y=mid.y+dx*offset/len
    for(const node of obstacles){
      if(node===a||node===b)continue
      const t=((node.x-a.x)*dx+(node.y-a.y)*dy)/(len*len)
      if(t<-.15||t>1.15)continue
      const delta=((node.y-a.y)*dx-(node.x-a.x)*dy)/len-2*t*(1-t)*offset
      score+=Math.max(0,node.r+10-Math.abs(delta))*6
      const v=t+(node.r+13)*dy/(len*len)
      const label=((node.y+node.r+13-a.y)*dx-(node.x-a.x)*dy)/len-2*v*(1-v)*offset
      const margin=(Math.abs(dy)*(node.labelWidth/2+4)+Math.abs(dx)*11)/len
      if(v>0&&v<1)score+=Math.max(0,margin-Math.abs(label))
    }
    if(score<best){best=score;center={x,y}}
    if(score===0)break
  }
  function end(p:Placed){
    const d=Math.max(1,Math.hypot(center.x-p.x,center.y-p.y))
    const vx=(center.x-p.x)/d,vy=(center.y-p.y)/d
    let gap=p.r+6
    // When the destination is above the source, land the arrow just outside
    // its caption instead of letting the text or selected badge cover the tip.
    if(p===b&&!compare&&vy>0){
      const side=(p.labelWidth/2+8)/Math.max(.001,Math.abs(vx))
      if(side*vy>=p.r+7){
        const clear=Math.min(side,(p.r+29)/vy)+2
        gap=Math.max(gap,Math.min(clear,len-a.r-19))
      }
    }
    return (p.x+vx*gap)+','+(p.y+vy*gap)
  }
  return 'M'+end(a)+' Q'+center.x+','+center.y+' '+end(b)
}

const Drawing=memo(function Drawing({positions,edges,id,focused}:{
  positions:Map<string,Placed>;edges:Edge[];id:string;focused:boolean
}){
  const [hover,point]=useState('')
  const looking=!focused&&positions.has(hover)?hover:id
  const nearby=new Set<string>()
  const paths=useMemo(()=>{
    const nodes=[...positions.values()]
    const cited=new Set(edges.filter(e=>e.kind==='cite').map(e=>e.from+'>'+e.to))
    return edges.map(e=>{
      const swap=e.kind==='compare'&&cited.has(e.to+'>'+e.from)
      return route(positions.get(swap?e.to:e.from)!,positions.get(swap?e.from:e.to)!,e.kind==='compare',nodes)
    })
  },[positions,edges])
  const back=[],front=[]
  for(let i=0;i<edges.length;i++){
    const e=edges[i]
    const on=e.from===looking||e.to===looking
    if(on){nearby.add(e.from);nearby.add(e.to)}
    const stroke=<path key={e.kind+e.from+'>'+e.to} d={paths[i]}
      className={'netEdge '+e.kind+(on?' near':'')} markerEnd={e.kind==='cite'?'url(#paper-arrow)':''}/>
    if(on)front.push(<path key={'bridge'+e.kind+e.from+'>'+e.to} className="netBridge" d={paths[i]}/>,stroke)
    else back.push(stroke)
  }
  return <>
    <defs>
      <radialGradient id="netMarble" cx=".34" cy=".18" r=".90">
        <stop offset="0" stopColor="var(--net-light)"/>
        <stop offset=".56" stopColor="var(--accent)"/>
        <stop offset="1" stopColor="var(--net-dark)"/>
      </radialGradient>
      <marker id="paper-arrow" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" viewBox="0 0 9 9" refX="8" refY="4.5" orient="auto">
        <path d="M0 0L9 4.5 0 9 2 4.5Z" fill="var(--accent)"/>
      </marker>
    </defs>
    <g aria-hidden="true">{back}{front}</g>
    {[...positions.values()].map(p=>{
      const key=p.paper.id,current=key===id,lit=key===looking
      return <g key={key} data-paper={key} tabIndex={0} role="button" aria-pressed={current}
        aria-label={p.name+'，引用 '+p.outgoing+'，被引 '+p.incoming+'，对照 '+p.comparisons}
        transform={'translate('+p.x+' '+p.y+')'}
        className={'netNode'+(current?' current':'')+(lit?' lit':nearby.has(key)?' related':'')+(!p.neighbors.size?' orphan':'')}
        onPointerEnter={()=>point(key)} onPointerLeave={()=>point('')} onFocus={()=>point(key)} onBlur={()=>point('')}>
        <title>{p.paper.title+' · '+citation(p.paper)}</title>
        <circle className="netHit" r={p.r+11}/>
        <circle className="netRing" r={p.r+4}/>
        <circle className="netDot" r={p.r}/>
        <circle className="netCore" r={Math.max(1.8,p.r*.26)}/>
        {(lit||current)&&<rect className="netCaption" x={-p.labelWidth/2-7} width={p.labelWidth+14} y={p.r+8} height={21} rx={6}/>}
        <text y={p.r+23} textAnchor="middle">{p.caption}</text>
      </g>
    })}
  </>
})

function Viewport({items,edges,id,select,children,focused}:{items:Vertex[];edges:Edge[];id:string;select:(id:string)=>void;children:ReactNode;focused:boolean}){
  const frame=useRef<HTMLDivElement>(null)
  const [size,resize]=useState<Size>({width:0,height:0})
  const [camera,move]=useState(HOME)
  const drag=useRef<{pointer:number;start:Point;camera:Camera;moved:boolean}|null>(null)
  const positions=useMemo(()=>size.width?layout(items,size):new Map<string,Placed>(),[items,size])
  const zoom=camera.zoom
  useLayoutEffect(()=>{
    const box=frame.current!
    function measure(){
      if(!box.clientWidth||!box.clientHeight)return
      resize(old=>old.width===box.clientWidth&&old.height===box.clientHeight?old:{width:box.clientWidth,height:box.clientHeight})
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(box)
    return ()=>observer.disconnect()
  },[])
  function bound(c:Camera){
    const x=size.width*(c.zoom/2+.28),y=size.height*(c.zoom/2+.28)
    return {...c,x:clamp(c.x,-x,x),y:clamp(c.y,-y,y)}
  }
  function magnify(factor:number,x=0,y=0){
    move(old=>{
      const zoom=clamp(old.zoom*factor,.6,4)
      return bound({zoom,x:x-(x-old.x)*zoom/old.zoom,y:y-(y-old.y)*zoom/old.zoom})
    })
  }
  useEffect(()=>{
    const box=frame.current!
    function wheel(e:WheelEvent){
      e.preventDefault()
      const rect=box.getBoundingClientRect()
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?size.height:1)
      magnify(Math.exp(clamp(-delta*.00165,-.4,.4)),e.clientX-rect.left-size.width/2,e.clientY-rect.top-size.height/2)
    }
    box.addEventListener('wheel',wheel,{passive:false})
    return ()=>box.removeEventListener('wheel',wheel)
  },[size])
  function reveal(key:string){
    const p=positions.get(key)
    if(!p)return
    move(old=>{
      if(old.zoom===1&&old.x===0&&old.y===0)return old
      const dx=(p.x-size.width/2)*old.zoom,dy=(p.y-size.height/2)*old.zoom
      return Math.abs(old.x+dx)>size.width/2-26||Math.abs(old.y+dy)>size.height/2-32?{...old,x:-dx,y:-dy}:old
    })
  }
  useLayoutEffect(()=>{reveal(id)},[id,positions])
  function pointerMove(e:DragEvent<HTMLDivElement>){
    const start=drag.current
    if(!start||e.pointerId!==start.pointer)return
    const dx=e.clientX-start.start.x,dy=e.clientY-start.start.y
    if(!start.moved){
      if(Math.hypot(dx,dy)<4)return
      start.moved=true;e.currentTarget.setPointerCapture(e.pointerId)
    }
    move(bound({...start.camera,x:start.camera.x+dx,y:start.camera.y+dy}))
  }
  const keyFor=(el:EventTarget)=>(el as Element).closest<SVGGElement>('[data-paper]')?.dataset.paper
  function keys(e:KeyboardEvent){
    if(e.altKey||e.ctrlKey||e.metaKey)return
    const key=keyFor(e.target)
    if((e.key==='Enter'||e.key===' ')&&key)select(key)
    else if(e.key==='+'||e.key==='=')magnify(1.25)
    else if(e.key==='-')magnify(.8)
    else if(e.key==='Home'||e.key==='0')move(HOME)
    else if(e.key.startsWith('Arrow')){
      const dx=e.key==='ArrowLeft'?50:e.key==='ArrowRight'?-50:0
      const dy=e.key==='ArrowUp'?50:e.key==='ArrowDown'?-50:0
      move(old=>bound({...old,x:old.x+dx,y:old.y+dy}))
    }else return
    e.preventDefault()
  }
  return <>
  <div className="netStrip">
    {children}
    <div className="netZoom" aria-label="画布缩放" role="group">
      <Button label="缩小图谱" onClick={()=>magnify(.8)} disabled={zoom<=.6}><Minus/></Button>
      <button title="还原比例和位置" onClick={()=>move(HOME)}>{Math.round(zoom*100)}%</button>
      <Button label="放大图谱" onClick={()=>magnify(1.25)} disabled={zoom>=4}><Plus/></Button>
      <Button label="图谱全览" onClick={()=>move(HOME)}><Maximize/></Button>
    </div>
  </div>
  <div className="netCanvas">
    <div ref={frame} className="netPlane" tabIndex={0} aria-label="文献图谱，可拖动画布、滚轮缩放、单击选择文献" role="group"
       onPointerDown={e=>{
         if(!e.isPrimary||e.button!==0)return
         drag.current={pointer:e.pointerId,start:{x:e.clientX,y:e.clientY},camera,moved:false}
       }}
       onPointerMove={pointerMove}
       onPointerCancel={()=>{drag.current=null}}
       onPointerLeave={()=>{if(!drag.current?.moved)drag.current=null}}
       onPointerUp={e=>{if(drag.current?.pointer===e.pointerId)drag.current=null}}
       onClick={e=>{const key=keyFor(e.target);if(key)select(key)}}
       onFocus={e=>{const key=keyFor(e.target);if(key&&(e.target as Element).matches(':focus-visible'))reveal(key)}}
       onKeyDown={keys}>
      <svg width="100%" height="100%">
        <g transform={'translate('+(camera.x+size.width*(1-zoom)/2)+' '+(camera.y+size.height*(1-zoom)/2)+') scale('+zoom+')'}>
          {positions.size>0&&<Drawing positions={positions} edges={edges} id={id} focused={focused}/>}
        </g>
      </svg>
    </div>
  </div></>
}

export default function NetworkMap({papers,edges,current,select,follow,read,connect,scope='全库图谱'}:Props){
  const {catalog}=useContext(Reading)
  const [compare,toggle]=useState(true)
  const [focused,isolate]=useState(false)
  const {nodes,pages}=useMemo(()=>indexGraph(papers,edges,catalog),[papers,edges,catalog])
  const active=nodes.get(current.id)!
  const page=Math.floor(active.index/PAGE)
  const sheet=pages[page]
  const comparisons=sheet.edges.filter(e=>e.kind==='compare').length
  const visible=useMemo(()=>{
    const list=compare?sheet.edges:sheet.edges.filter(e=>e.kind==='cite')
    const near=(e:Edge)=>e.from===current.id||e.to===current.id
    if(focused)return list.filter(near).slice(0,MAX_EDGES)
    if(list.length<=MAX_EDGES)return list
    return [...list.filter(near),...list.filter(e=>!near(e))].slice(0,MAX_EDGES)
  },[sheet,compare,current.id,focused])
  const clipped=!focused&&(compare?sheet.edges.length:sheet.edges.length-comparisons)>MAX_EDGES
  return <section className={'networkMap'+(focused?' focused':'')} aria-label={scope}>
    <Viewport key={page} items={sheet.items} edges={visible} id={current.id} select={select} focused={focused}>
      <span className="netCount">{nodes.size} 篇{clipped?' · 展示 '+visible.length+' 条':'论文'}</span>
      {pages.length>1&&<div className="netPages" title="按文献关联分页，仅显示当前页内的连线。跨页关系可在纵向引用中查看。">
        <Button label="上一页图谱" disabled={!page} onClick={()=>select(pages[page-1].items[0].paper.id)}><ChevronLeft/></Button>
        {page+1} / {pages.length}
        <Button label="下一页图谱" disabled={page===pages.length-1} onClick={()=>select(pages[page+1].items[0].paper.id)}><ChevronRight/></Button>
      </div>}
      {!sheet.edges.length?<span>{pages.length>1?'本页暂无连线':'暂无连线'}，可用“添加关系”连接文献</span>:<>
      <span className="netCitations" title="箭头从引用文献指向被引用文献。圆点越大，库内被引越多。"><ArrowRight/>{pages.length>1?'页内引用':'引用'} {sheet.edges.length-comparisons}</span>
      <button className="netCompare" aria-pressed={compare} disabled={!comparisons} onClick={()=>toggle(v=>!v)} title={compare?'隐藏横向对照':'显示横向对照'}>
        <i/>{pages.length>1?'页内对照':'横向对照'} {comparisons}<span/>
      </button>
      </>}
      <div className="space"/>
      <small>{focused?'当前可见 '+visible.length+' 条连线':clipped?'优先显示选中文献的关系':'拖动画布 · 滚轮缩放'}</small>
      {(sheet.edges.length>0||focused)&&<button className="netFocus" aria-pressed={focused} onClick={()=>isolate(v=>!v)} title="只显示与当前论文直接相连的关系" aria-label="仅看当前关联"><Focus/><span>仅看关联</span></button>}
    </Viewport>
    <div className="netReadout">
      <div key={current.id} className="netDetails" aria-live="polite">
        <div><b>{active.name}</b><span>{citation(current)}</span>
          <span>引用 {active.outgoing}　被引 {active.incoming}　对照 {active.comparisons}</span>
        </div>
        <p title={current.title}>{active.name===current.title?current.authors||citation(current):current.title}</p>
      </div>
      {connect&&<button className="secondary netRoute" onClick={connect}><Route/>找路径</button>}
      <button className="secondary" onClick={follow}><GitFork/>追踪引用</button>
      <button className="primary" onClick={read}>{current.hasPdf?<><BookOpen/>打开论文</>:<><FileText/>查看题录</>}</button>
    </div>
  </section>
}
