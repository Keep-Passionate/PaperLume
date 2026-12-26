import {memo,useContext,useEffect,useRef,type CSSProperties} from 'react'
import {Reading,short} from '../catalog'
import type {Paper} from '../types'
import type {ProjectStyle} from './types'
import {motionAllowed} from '../Appearance'

const artwork=(style:ProjectStyle,light:boolean)=>'./atlas/'+style+(light?'-light':'-dark')+'.webp'
const Orbit=[[23,61],[53,18],[79,52],[46,79]]
const Ridge=[[22,59],[55.5,16],[77,37],[40,60]]
type Props={style:ProjectStyle;light:boolean;papers:Paper[];pick:(p:Paper)=>void;hidden:boolean}
export const Atlas=memo(function Atlas({style,light,papers,pick,hidden}:Props){
 const {catalog}=useContext(Reading)
 const ref=useRef<HTMLDivElement>(null)
 const ridge=style==='ridge'||style==='tide'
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
 return <div className={'labAtlas '+(ridge?'ridge':'orbit')+(hidden?' paused':'')} ref={ref} role="group" aria-label="论文导航">
  <div className="atlasShift">
    <img key={style+light} src={artwork(style,light)} decoding="async" draggable={false} width="1760" height="856"
      alt="" className="plate" aria-hidden="true" onLoad={e=>{e.currentTarget.dataset.ready='true'}}/>
    <i className="atlasBreathe" aria-hidden="true"/>
    <i className="atlasDust" aria-hidden="true"/>
    {!ridge&&<i className="atlasArc" aria-hidden="true"><b/><b/></i>}
    {papers.slice(0,4).map((p,j)=>{
     const [x,y]=(ridge?Ridge:Orbit)[j]
     return <button key={p.id} type="button" style={{left:x+'%',top:y+'%','--seq':j} as CSSProperties}
       className={'mapPin pin'+j} aria-label={'速览 '+short(p,catalog)} title={p.title} onClick={()=>pick(p)}>
       <i/><span>{short(p,catalog)}</span>
     </button>
    })}
  </div>
 </div>
})
