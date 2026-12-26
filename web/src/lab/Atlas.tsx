import {useContext,useEffect,useImperativeHandle,useMemo,useRef,useState,type ReactNode,type Ref} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,ChevronLeft,ChevronRight,ListOrdered,Route,Waypoints} from 'lucide-react'
import {Reading,readData,short,type Edge} from '../catalog'
import type {Paper} from '../types'
import {explain,notify} from '../bridge'
import type {PageIntent} from './usePageIntent'
import {graphScreen} from '../screens'
import {lab,useDesk,type Study,type Trail} from './types'
import {neighborhood} from './neighbors'
import {Sky} from './Sky'
import './atlas.css'

export type GuideFocus={follow:(id:string,immediate?:boolean)=>void}
type Props={anticipate:PageIntent;ref:Ref<GuideFocus>;light:boolean;papers:Paper[];pick:(p:Paper)=>void;graph:(p:Paper)=>void;hidden:boolean;children:ReactNode}
export function Atlas({anticipate,ref,light,papers,pick,graph,hidden,children}:Props){
 const {catalog,initialEdges}=useContext(Reading)
 const {open,overview,active,navigate,show,revision,trailChange}=useDesk()
 const head=overview?.trails?.[0]
 const [focus,select]=useState('')
 const [edges,link]=useState<Edge[]>(initialEdges||[])
 const [visible,display]=useState(false)
 const [study,set]=useState<Study>()
 const delay=useRef(0)
 useImperativeHandle(ref,()=>({follow(id,immediate){
   clearTimeout(delay.current)
   if(visible||hidden||focus===id)return
   if(immediate)select(id)
   else delay.current=window.setTimeout(()=>select(id),95)
 }}),[focus,visible,hidden])
 useEffect(()=>{
    if(hidden||initialEdges)return
    let live=true
    void readData<Edge[]>('graph.edges',[]).then(rows=>{if(live)link(rows)}).catch(()=>{if(live)link([])})
    return ()=>{live=false;clearTimeout(delay.current)}
 },[hidden,revision,initialEdges])
 const {pins,connections}=useMemo(()=>neighborhood(papers,edges,focus),[papers,edges,focus])
 useEffect(()=>{
   if(!visible||hidden)return
   if(!head){display(false);set(undefined);return}
   let live=true
   const apply=(trail:Trail)=>{
     if(!live)return
     if(trail.route.archived||trail.steps.length===0){display(false);set(undefined);return}
     set(old=>{
       const next=trail.steps.find(s=>!s.completed&&s.available)||trail.steps.find(s=>s.available)||trail.steps[0]
       const prior=old?.trail.route.id===trail.route.id?old.trail.steps[old.position-1]:undefined
       const now=prior&&trail.steps[prior.position-1]
       const keep=now&&(!now.completed||prior!.completed)
       return {trail,position:keep?now.position:next.position}
     })
   }
   if(trailChange?.route.id===head.id&&trailChange.route.updated===head.updated)apply(trailChange)
   else void lab<Trail>('trails',{project:head.project,id:head.id}).then(apply).catch(e=>{
     if(live){display(false);set(undefined);notify(explain(e))}
   })
   return ()=>{live=false}
 },[visible,head?.id,head?.updated,hidden,revision,trailChange])
 const route=visible&&study?.trail.route.id===head?.id?study:undefined
 const current=route?.trail.steps[route.position-1]
 const paper=papers.find(p=>p.id===current?.paper)
 const step=(position:number)=>set(old=>old&&old.trail.steps[position-1]?{...old,position}:old)
 const close=()=>{display(false);set(undefined)}
 const target=route?paper:pins[0]
 return <div className={'labStage'+(route?' browsing':'')} onKeyDown={e=>{
    if(!route||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.key==='Escape')close()
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();step(route.position+(e.key==='ArrowLeft'?-1:1))
    }
 }}>
   <Sky style={active?.style||'orbit'} {...{papers,light,pins,connections,pick,hidden,step}} study={route}/>
   {route&&current?<div className="labLead skyGuide">
     <div className="guideBack">
       <button onClick={close}><ArrowLeft/>返回项目</button>
       <span/><button title={route.trail.route.title} onClick={()=>show({view:'trail',id:route.trail.route.id})}><ListOrdered/>精读路线</button>
       <code>{String(current.position).padStart(2,'0')} / {String(route.trail.steps.length).padStart(2,'0')}</code>
     </div>
     <div className="guideCopy" key={current.position} aria-live="polite">
       <h1 title={paper?.title}>{paper?short(paper,catalog):'原文未收录'}</h1>
       <h3 title={current.heading}>{current.heading}</h3>
       <p title={current.question}>{current.question||route.trail.route.goal}</p>
     </div>
     <div className="labActions">
       <button className="labMainBtn" disabled={!current.available||!paper?.hasPdf} onPointerEnter={e=>anticipate(e,paper,current.page)}
          onClick={()=>paper&&open(paper,current.page,route)}><BookOpen/>{current.available?'阅读第 '+current.page+' 页':'原文暂不可用'}<ArrowRight/></button>
       <div className="guidePrevNext">
         <button aria-label="上一站" title="上一站  ←" disabled={route.position===1} onClick={()=>step(route.position-1)}><ChevronLeft/></button>
         <button aria-label="下一站" title="下一站  →" disabled={route.position===route.trail.steps.length} onClick={()=>step(route.position+1)}><ChevronRight/></button>
       </div>
     </div>
   </div>:children}
   {active&&<div className="labMap">
    {head&&!route&&<button className="mapTour" aria-pressed={visible} title={head.title} onClick={()=>display(true)}>
       <Route/>{visible?'正在打开':'浏览路线'}</button>}
    <button onPointerEnter={graphScreen.prepare} title={target?'查看 '+short(target,catalog)+' 的文献关系':'文献关系'}
       onClick={()=>target?graph(target):navigate('relations')}><Waypoints/>文献关系<ArrowUpRight/></button>
   </div>}
 </div>
}
