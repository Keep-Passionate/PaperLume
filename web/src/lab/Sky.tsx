import {memo,useContext,useEffect,useRef,useState,type CSSProperties} from 'react'
import {Check} from 'lucide-react'
import {Reading,short,type Edge} from '../catalog'
import type {Paper} from '../types'
import type {ProjectStyle,Study} from './types'
import {motionAllowed} from '../Appearance'
import {arc,type Point} from './neighbors'

const artwork=(style:ProjectStyle,light:boolean)=>'./atlas/'+style+(light?'-light':'-dark')+'.webp'
const orbit:Point[]=[[24,56],[52,19],[78,49],[46,76]]
const ridge:Point[]=[[23,57],[55.5,18],[76,39],[42,69]]
const loop:Point[]=[[21,52],[38,23],[62,24],[80,47],[62,70],[36,73]]
const climb:Point[]=[[17,62],[30,38],[44,56],[57,23],[72,37],[83,60]]
const arrange=([x,y]:Point,j:number)=>({left:x+'%',top:y+'%','--seq':j} as CSSProperties)

function Arrow({a,b,bend}:{a:Point;b:Point;bend:number}){
 const dx=10*(b[0]-a[0]),dy=4.8*(b[1]-a[1])
 const x=(a[0]+b[0])*5+dy*bend/2,y=(a[1]+b[1])*2.4-dx*bend/2
 return <path d="M-8 -5L2 0 -8 5" transform={'translate('+x+' '+y+') rotate('+Math.atan2(dy,dx)*180/Math.PI+')'} strokeWidth={2.5}/>
}
function Links({points,connections,pins,hover}:{points:Point[];connections:Edge[];pins:Paper[];hover:string}){
 return <svg className="skyLinks" viewBox="0 0 1000 480" preserveAspectRatio="none" aria-hidden="true">
   {connections.map((e,i)=>{
     const from=pins.findIndex(p=>p.id===e.from),to=pins.findIndex(p=>p.id===e.to)
     const a=points[from],b=points[to]
     const bend=(Math.abs(from-to)===2?.12:.25)*(from>to?-1:1)*(from+to===3&&(!from||!to)?-1:1)
     const d=arc(a,b,bend),lit=hover===e.from||hover===e.to
     return <g key={e.from+' '+e.to} className={e.kind+(lit?' lit':hover?' dim':'')} style={{'--edge':i} as CSSProperties}>
       <path className="inkLine" d={d} vectorEffect="non-scaling-stroke"/>
       {e.kind==='cite'&&<Arrow a={a} b={b} bend={bend}/>}
       {lit&&<path className="skyBeam" d={d} pathLength={100} vectorEffect="non-scaling-stroke"/>}
     </g>
   })}
 </svg>
}

type Props={style:ProjectStyle;light:boolean;papers:Paper[];pick:(p:Paper)=>void;hidden:boolean
  study?:Study;step:(position:number)=>void;pins:Paper[];connections:Edge[]}
export const Sky=memo(function Sky({style,light,papers,pick,hidden,study,step,pins,connections}:Props){
 const {catalog}=useContext(Reading)
 const ref=useRef<HTMLDivElement>(null)
 const [hover,highlight]=useState('')
 const mountain=style==='ridge'||style==='tide'
 const points=mountain?ridge:orbit,track=mountain?climb:loop
 useEffect(()=>{
   const box=ref.current!
   if(hidden)return
   let frame=0
   const update=(x=0,y=0)=>{
     cancelAnimationFrame(frame)
     frame=requestAnimationFrame(()=>{
       box.style.setProperty('--x',x+'px')
       box.style.setProperty('--y',y+'px')
     })
   }
   const move=(e:PointerEvent)=>{
     if(!motionAllowed())return
     const r=box.getBoundingClientRect()
     update(15*((e.clientX-r.x)/r.width-.5),11*((e.clientY-r.y)/r.height-.5))
   }
   const stop=()=>update()
   box.addEventListener('pointermove',move)
   box.addEventListener('pointerleave',stop)
   return ()=>{cancelAnimationFrame(frame);box.removeEventListener('pointermove',move);box.removeEventListener('pointerleave',stop)}
 },[hidden])
 const start=study?Math.floor((study.position-1)/6)*6:0
 const steps=study?.trail.steps.slice(start,start+6)
 const active=!study&&pins.some(p=>p.id===hover)?hover:''
 const name=(id:string)=>short(pins.find(p=>p.id===id)!,catalog)
 function relation(e:Edge){
   return name(e.from)+(e.kind==='cite'?' 引用了 ':' 与 ')+name(e.to)+(e.kind==='cite'?'':' 可对比')
 }
 return <div className={'labAtlas '+(mountain?'ridge':'orbit')+(hidden?' paused':'')+(study?' onTrail':'')} ref={ref} role="group" aria-label={study?'精读站点':'论文导航'}>
  <div className="atlasShift">
    <img key={style+light} src={artwork(style,light)} decoding="async" draggable={false} width="1760" height="856"
      alt="" className="plate" aria-hidden="true" onLoad={e=>{e.currentTarget.dataset.ready='true'}}/>
    <i className="atlasBreathe" aria-hidden="true"/>
    <i className="atlasDust" aria-hidden="true"/>
    {!study?<><Links points={points} pins={pins} hover={active} connections={connections}/>
    {pins.map((p,j)=>{
      const linked=connections.filter(e=>e.from===p.id||e.to===p.id)
      const link=active&&p.id!==active&&linked.find(e=>e.from===active||e.to===active)
      return <button key={p.id} type="button" style={arrange(points[j],j)}
        className={'mapPin pin'+j+(linked.length?' linked':'')} aria-label={'速览 '+short(p,catalog)}
        onPointerEnter={()=>highlight(p.id)} onPointerLeave={()=>highlight('')} onFocus={()=>highlight(p.id)} onBlur={()=>highlight('')}
        title={[p.title,...linked.map(relation)].join('\n')} onClick={()=>pick(p)}>
        <i/><span>{short(p,catalog)}</span>
        {link&&<em className={link.kind}>{link.kind==='compare'?'横向对比':link.from===active?'本篇引用':'引用本篇'}</em>}
      </button>
    })}</>:<>
    <svg className="skyLinks skyPath" viewBox="0 0 1000 480" preserveAspectRatio="none" aria-hidden="true">
     {steps!.slice(1).map((s,i)=>{
       const d=arc(track[i],track[i+1],(mountain&&i%2?-.25:.25))
       return <g className={s.position===study.position?'lit':s.position<study.position?'passed':''} key={s.position}>
         <path className="skyBase" d={d} vectorEffect="non-scaling-stroke"/>
         <path className="inkLine" d={d} vectorEffect="non-scaling-stroke"/>
         {s.position===Math.max(start+2,study.position)&&<path className="skyBeam" d={d} pathLength={100} vectorEffect="non-scaling-stroke"/>}
       </g>
     })}
    </svg>
    {steps!.map((s,j)=>{
      const paper=papers.find(p=>p.id===s.paper),title=paper?short(paper,catalog):'待恢复'
      return <button key={s.position} type="button" style={arrange(track[j],j)} aria-pressed={study.position===s.position}
        className={'skyStop s'+j+(s.completed?' done':'')+(!s.available?' missing':'')}
        aria-label={'第 '+s.position+' 站 · '+title+' 第 '+s.page+' 页'+(s.completed?' 已读':'')}
        title={s.heading+'\n'+s.question} onClick={()=>step(s.position)}>
         <i>{s.completed?<Check/>:String(s.position).padStart(2,'0')}</i>
         <span><b>{title}</b><small>p.{s.page}</small></span>
      </button>
    })}</>}
  </div>
 </div>
})
