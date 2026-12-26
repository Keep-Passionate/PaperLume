import {useEffect,useRef,useState} from 'react'
import {Check,ChevronLeft,ChevronRight,Circle,MessagesSquare,Route as RouteIcon,X} from 'lucide-react'
import {Button} from '../ui'
import {explain,notify,useStable} from '../bridge'
import {flushDrafts} from '../useNoteDrafts'
import {lab,useDesk,type Stop,type Study,type Trail} from './types'
import {stageStop} from '../pdf/session'
import type {PdfSelection} from '../pdf/PdfView'

type Props={study:Study;hidden:boolean;ready:boolean;viewWidth:()=>number;paper:string;go:(page:number)=>void;selection:PdfSelection|null}
export function TrailBar({study,paper,go,selection,hidden,ready,viewWidth}:Props){
 const {show,active,projectPapers,open,revision,trailChange,refreshTrails}=useDesk()
 const [session,view]=useState<Study|undefined>(study)
 const [saving,busy]=useState(false)
 const {trail,position}=session||study
 const {route,steps}=trail
 const item=steps.find(s=>s.position===position)
 const prev=steps.slice(0,position-1).reverse().find(s=>s.available)
 const next=steps.slice(position).find(s=>s.available)
 const enabled=!!session&&!route.archived&&route.project===active?.id&&item?.paper===paper&&item.available
 const previous=useRef({revision,trailChange})
 useEffect(()=>{
   let live=true
   const before=previous.current
   previous.current={revision,trailChange}
   const sync=(data:Trail)=>view(old=>old&&old.trail.route.id===data.route.id?(data.route.archived?undefined:{...old,trail:data}):old)
   if(trailChange!==before.trailChange&&trailChange?.route.id===route.id)sync(trailChange)
   if(before.revision!==revision&&session){
     void lab<Trail>('trails',{id:route.id,project:route.project}).then(t=>{if(live)sync(t)}).catch(()=>{})
   }
   return ()=>{live=false}
 },[revision,trailChange,route.id,route.project])
 const move=useStable((e:KeyboardEvent)=>{
   if(!enabled||hidden||!e.ctrlKey||e.shiftKey||e.altKey||e.isComposing||e.defaultPrevented||document.querySelector('dialog[open],.mindWrap'))return
   if(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]'))return
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
     e.preventDefault()
     void visit(e.key==='ArrowLeft'?prev:next)
   }
 })
 useEffect(()=>{
   window.addEventListener('keydown',move,true)
   return ()=>window.removeEventListener('keydown',move,true)
 },[move])
 const width=useStable(viewWidth)
 const stage=enabled&&ready&&next&&next.paper!==paper&&projectPapers.some(p=>p.id===next.paper&&p.hasPdf&&p.pages<=100)?next:undefined
 useEffect(()=>{
   if(!stage)return
   let idle=0,release:(()=>void)|undefined
   const tick=window.setTimeout(()=>{
     idle=requestIdleCallback(()=>{release=stageStop(stage.paper,stage.page,width())},{timeout:220})
   },180)
   return ()=>{clearTimeout(tick);cancelIdleCallback(idle);release?.()}
 },[stage?.page,stage?.paper,width])
 if(!enabled||hidden||!item)return null
 const title=route.title+' · '+position+' / '+route.total
 async function visit(stop?:Stop){
   if(!stop||saving)return
   const p=projectPapers.find(t=>t.id===stop.paper&&t.hasPdf)
   if(!p){notify('请核对此文是否仍在项目内。');return}
   const target={trail,position:stop.position}
   if(stop.paper===paper){view(target);go(stop.page);return}
   try{await flushDrafts();open(p,stop.page,target)}
   catch(e){notify(explain(e))}
 }
 async function mark(step:Stop){
   if(saving)return
   busy(true)
   try{
      const v=await lab<Trail>('progress',{project:route.project,id:route.id,position:step.position,done:!step.completed})
      view({trail:v,position});refreshTrails(v)
      if(v.route.done===v.route.total)notify('整条路线已完成，可以回到路线和 Codex 一起小结。')
   }catch(e){notify(explain(e))}finally{busy(false)}
 }
 function ask(step:Stop){
   const quote=selection?.text||''
   if(quote.length>24000){notify('请先缩短选区。');return}
   show({view:'capture',seed:{project:route.project,kind:'question',paper,page:selection?.page||step.page,
     title:step.heading,quote,body:step.question+'\n\n请结合第 '+step.page+' 页的原文回答，列出仍需要查证的条件。\n'+route.link+'?step='+step.position}})
 }
 return <div className="trailBar" role="group" aria-label="精读路线">
   <button className="currentTrail" onClick={()=>show({view:'trail',id:route.id})} title={title} aria-label="查看精读路线">
     <RouteIcon/><span>{route.title}</span><b>{position} / {route.total}</b>
   </button>
   <div className="trailTicks" title="Ctrl + ← / → 切换精读位置">
     <Button label="上一站" disabled={!prev||saving} onClick={()=>visit(prev)}><ChevronLeft/></Button>
     <Button label="下一站" disabled={!next||saving} onClick={()=>visit(next)}><ChevronRight/></Button>
   </div>
   <button className="trailPrompt" title={item.question} onClick={()=>go(item.page)}>
    <b>P{item.page}</b><span>{item.heading}</span><i>{item.question}</i>
   </button>
   <button className="trailAsk" title={selection?'带选中原文向 Codex 提问':'向 Codex 提问'} onClick={()=>ask(item)}>
    <MessagesSquare/>问 Codex
   </button>
   <button className="trailComplete" aria-pressed={!!item.completed} disabled={saving} onClick={()=>mark(item)}>
    {item.completed?<><Check/>已完成</>:<><Circle/>完成本站</>}
   </button>
   <Button label="退出精读路线" onClick={()=>view(undefined)}><X/></Button>
 </div>
}
