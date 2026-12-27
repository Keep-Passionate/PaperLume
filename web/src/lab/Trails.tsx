import {useContext,useEffect,useRef,useState} from 'react'
import {Archive,ArchiveRestore,ArrowDown,ArrowUp,ArrowUpRight,BookMarked,Check,ChevronRight,CircleCheck,Copy,Ellipsis,FilePlus2,ListPlus,MessagesSquare,Play,Plus,Route as RouteIcon,SquareTerminal,Trash2} from 'lucide-react'
import {Reading,short,citation} from '../catalog'
import {copy,explain,notify,useStable} from '../bridge'
import {Button,Menu,Select} from '../ui'
import type {Paper} from '../types'
import {prepareReader} from '../screens'
import {lab,useDesk,age,ticket,type Checkpoint,type RouteSeed,type Trail,type TrailHead,type Stop} from './types'
import {Blank,Busy,Sheet,useAction} from './Sheet'
import './trails.css'
import {TrailMap} from './TrailMap'
import {ListOrdered,Network} from 'lucide-react'

function Meter({route:r}:{route:TrailHead}){
 return <div className="trailMeter" role="progressbar" aria-label="已完成的阅读位置" aria-valuenow={r.done} aria-valuemax={r.total}>
   <i style={{width:r.done/Math.max(1,r.total)*100+'%'}}/>
 </div>
}
export function Trails({archived=false}:{archived?:boolean}){
 const {show,active,revision}=useDesk()
 const [rows,list]=useState<TrailHead[]>()
 const [error,warn]=useState('')
 useEffect(()=>{
   let live=true
   void lab<TrailHead[]>('trails',{project:active!.id,archived}).then(v=>{if(live)list(v)}).catch(e=>{if(live)warn(explain(e))})
   return ()=>{live=false}
 },[active?.id,archived,revision])
 return <Sheet title={archived?'归档路线':'精读路线'} back={archived?{view:'trails'}:undefined}
   actions={!archived?<Button label="归档路线" onClick={()=>show({view:'trails',archived:true})}><Archive/></Button>:undefined}
   foot={!archived&&<>
    <button className="secondary" onClick={()=>show({view:'capture',seed:{kind:'question',title:'请规划一条精读路线',
       body:'请围绕项目问题选择 3 至 6 篇相关论文，先核对已有路线和 PDF 的物理页码。用 paperlume_route 保存一条有顺序的中文精读路线，每一步写清要从图、表或公式核实什么，最后给出路线链接。'}})}>
       <SquareTerminal/>请 Codex 规划</button>
    <div className="space"/>
    <button className="primary" onClick={()=>show({view:'plan'})}><Plus/>新建路线</button>
   </>}>
   {!archived&&<p className="labHint">围绕一个问题，在论文之间按页阅读。阅读进度和整篇论文的已读状态分别保存。</p>}
   {error?<p className="labMessage">{error}</p>:!rows?<Busy/>:rows.length?rows.map(r=>
    <button key={r.id} className="trailCard" onClick={()=>show({view:'trail',id:r.id})}>
     <span><RouteIcon/>{r.author==='user'?'我':'Codex'} · {age(r.updated)}<span className="space"/>{r.done} / {r.total} <ChevronRight/></span>
     <b>{r.title}</b>
     {r.goal&&<p>{r.goal}</p>}
     <Meter route={r}/>
    </button>
   ):<Blank>{archived?'暂时没有归档的路线。':'从当前项目的 PDF 挑选几页，或请 Codex 结合论文帮你规划。'}</Blank>}
 </Sheet>
}

export function TrailView({id,papers}:{id:string;papers:Paper[]}){
 const {active,show,open,refreshTrails,revision}=useDesk()
 const project=active!.id
 const {catalog}=useContext(Reading)
 const {busy,run,error,report}=useAction()
 const [data,display]=useState<Trail>()
 const [mapped,diagram]=useState(false)
 const serial=useRef(0)
 useEffect(()=>{
   const seq=++serial.current
   void lab<Trail>('trails',{id,project}).then(t=>{if(seq===serial.current)display(t)})
    .catch(e=>{if(seq===serial.current)report(explain(e))})
   return ()=>{serial.current++}
 },[project,id,revision])
 if(!data)return <Sheet title="精读路线" back={{view:'trails'}}>{error||<Busy/>}</Sheet>
 const {route:r,steps}=data
 const next=steps.find(s=>s.available&&!s.completed)
 const start=next||steps.find(s=>s.available)
 const done=r.done===r.total
 function commit(changes:{archived:boolean}|{position:number;done:boolean}){
   void run(async()=>{
     const t=await lab<Trail>('progress',{project,id,...changes})
     serial.current++;display(t);refreshTrails(t)
     if('archived' in changes){
        show({view:'trails',archived:false})
        notify(changes.archived?'已归档，进度会保留':'已恢复精读路线')
     }
   })
 }
 function travel(s:Stop){
   const p=papers.find(p=>p.id===s.paper&&!p.deletedAt&&p.hasPdf)
   if(!p||!s.available){notify('原文暂时无法使用。');return}
   open(p,s.page,{trail:data!,position:s.position})
 }
 return <Sheet title="精读路线" back={{view:'trails',archived:r.archived}} wide
    actions={<>
     <button className="trailMode" aria-pressed={mapped} onClick={()=>diagram(!mapped)}>
       {mapped?<><ListOrdered/>阅读清单</>:<><Network/>路线导图</>}
     </button>
     <Button label="复制路线链接" onClick={()=>copy(r.link)}><Copy/></Button>
     <Menu label="路线选项" trigger={<Ellipsis/>}>{()=> <>
       <button onClick={()=>show({view:'plan',from:data})}><FilePlus2/>调整后另存</button>
       <button disabled={busy} onClick={()=>commit({archived:!r.archived})}>{r.archived?<><ArchiveRestore/>恢复路线</>:<><Archive/>归档路线</>}</button>
     </>}</Menu>
    </>}
    foot={r.archived?<button className="primary" disabled={busy} onClick={()=>commit({archived:false})}><ArchiveRestore/>恢复路线</button>:
     <>
      <button className="secondary" onClick={()=>show({view:'capture',seed:{kind:'question',title:('对照阅读 · '+r.title).slice(0,160),
        body:'请用 paperlume_trails 查看这条路线和我的阅读进度。结合我保存的相关证据，整理目前可以支持的观点、仍缺的证据与下一步阅读建议。标注论文页码。',quote:r.link}})}><MessagesSquare/>与 Codex 小结</button>
      <div className="space"/>
      <button className="primary" disabled={!start||busy} onPointerEnter={prepareReader} onClick={()=>start&&travel(start)}><Play/>{done?'从头回看':next?'从第 '+next.position+' 站继续':'回看原文'}</button>
     </>}>
   <div className="trailLead">
    <div><RouteIcon/>{r.author==='user'?'我的路线':'Codex 精读'}<span className="space"/>
     {done&&<><CircleCheck/>已完成</>} {r.done} / {r.total}</div>
    <h3>{r.title}</h3>
    {r.goal&&<p>{r.goal}</p>}
    <Meter route={r}/>
   </div>
   {error}
   {r.available<r.total&&<p className="labHint">有 {r.total-r.available} 处原文暂不可用。请确认论文仍在此项目且带有本地 PDF。</p>}
   {mapped?<TrailMap trail={data} papers={papers} jump={travel} disabled={r.archived||busy}/>:<div className="trailSteps">
    {steps.map(s=>{
       const paper=papers.find(t=>t.id===s.paper)
       return <div className={'trailLine'+(s.completed?' done':'')+(s===next?' upcoming':'')} key={s.position}>
        <button className="trailNumber" disabled={!s.available||r.archived||busy}
         title={s.completed?'恢复为未完成':'标记此站已完成'} aria-pressed={!!s.completed}
         aria-label={'第 '+s.position+' 站已完成'} onClick={()=>commit({position:s.position,done:!s.completed})}>
         {s.completed?<Check/>:String(s.position).padStart(2,'0')}
        </button>
        <button className="trailStop" onPointerEnter={prepareReader} disabled={!s.available||r.archived||busy} onClick={()=>travel(s)}>
         {paper&&<small><b>{short(paper,catalog)}</b>{citation(paper)}<em>P. {s.page}</em><ArrowUpRight/></small>}
         <strong>{s.heading}</strong><span>{s.question}</span>
        </button>
       </div>
    })}
   </div>}
 </Sheet>
}


type StepForm=Checkpoint&{uid:string}
export function Plan({first,from,seed}:{first?:Partial<Checkpoint>;from?:Trail;seed?:RouteSeed}){
 const {active,show,projectPapers,refreshTrails}=useDesk()
 const {catalog}=useContext(Reading)
 const available=projectPapers.filter(p=>p.hasPdf&&p.pages>0)
 const existing=seed?.steps??from?.steps.filter(s=>s.available)
 const [title,name]=useState(from?(from.route.title.slice(0,100)+' · 新版'):seed?.title||'')
 const [goal,aim]=useState(from?.route.goal||seed?.goal||'')
 const [dirty,touch]=useState(false)
 const {busy,error,run}=useAction()
 const [operation]=useState(ticket)
 const entry=(t?:Partial<Checkpoint>):StepForm=>({
    uid:ticket(),paper:t?.paper||available[0]?.id||'',page:t?.page||1,heading:t?.heading||'',question:t?.question||''
 })
 const [steps,list]=useState<StepForm[]>(()=>existing?.length?existing.map(entry):[entry(first)])
 const change=(items:StepForm[])=>{touch(true);list(items)}
 function edit(row:StepForm,values:Partial<Checkpoint>){
   change(steps.map(v=>v===row?{...v,...values}:v))
 }
 function move(i:number,d:number){
   const next=steps.slice()
   next.splice(i+d,0,next.splice(i,1)[0])
   change(next)
 }
 const options=Object.fromEntries(available.map(p=>[p.id,short(p,catalog)+' · '+citation(p)]))
 const save=useStable(async()=>{
  await run(async()=>{
   if(!title.trim())throw Error('请为路线取一个简短的标题。')
   const input=steps.map(({paper,page,heading,question},i)=>{
     if(!available.some(p=>p.id===paper&&p.pages>=page&&page>=1&&Number.isInteger(page)))throw Error('请检查第 '+(i+1)+' 站的论文和页码。')
     if(!heading.trim()||!question.trim())throw Error('请补齐第 '+(i+1)+' 站的小标题和问题。')
     return {paper,page,heading,question}
   })
   const head=await lab<TrailHead>('route',{project:active!.id,title,goal,steps:input,ticket:operation})
   refreshTrails()
   show({view:'trail',id:head.id})
  })
 })
 return <Sheet title={from?'另存精读路线':'规划精读路线'} wide back={from?{view:'trail',id:from.route.id}:{view:'trails'}} changed={dirty}
   foot={<>
     <button className="secondary" disabled={busy||steps.length>=30||!available.length} onClick={()=>{
       const p=available.find(p=>!steps.some(s=>s.paper===p.id))
       change([...steps,entry({paper:p?.id})])
       requestAnimationFrame(()=>document.querySelector('.stepEdit:last-child')?.scrollIntoView({block:'nearest'}))
     }}><ListPlus/>添加一站</button>
     <span className="space"/><small>{steps.length} / 30</small>
     <button className="primary" disabled={busy||!available.length} onClick={save}><Check/>保存路线</button>
    </>}>
    {!available.length?<Blank>请先把带 PDF 的论文加入当前项目。</Blank>:
     <div className="labForm trailForm" onChange={()=>touch(true)}>
       {seed&&<p className="labHint">已按导图中的探索顺序填入可定位的页面。可调整先后与问题，保存后才会新增路线。</p>}
       {from&&<p className="labHint">原路线和进度保留。新路线从零开始，已跳过无法定位的页面。</p>}
       <label className="labField">标题<input data-focus value={title} placeholder="给这组阅读任务取个名字" maxLength={108} onChange={e=>name(e.target.value)}/></label>
       <label className="labField">阅读目标 <textarea rows={2} maxLength={900} placeholder="读完要回答什么问题？" value={goal} onChange={e=>aim(e.target.value)}/></label>
       {steps.map((s,i)=>{
        const p=available.find(p=>p.id===s.paper)
        const jumps=catalog[s.paper]?.jumps
        return <section className="stepEdit" key={s.uid}>
         <div className="labInline">
          <b>第 {i+1} 站</b><div className="space"/>
          <Button label="上移" disabled={busy||i===0} onClick={()=>move(i,-1)}><ArrowUp/></Button>
          <Button label="下移" disabled={busy||i+1===steps.length} onClick={()=>move(i,1)}><ArrowDown/></Button>
          <Button label="移除阅读位置" disabled={busy||steps.length===1} onClick={()=>change(steps.filter(v=>v!==s))}><Trash2/></Button>
         </div>
         <div className="stepSource">
           <Select label={'第 '+(i+1)+' 站论文'} options={options} value={s.paper} onChange={paper=>edit(s,{paper,page:1})}/>
           <label>第<input aria-label={'第 '+(i+1)+' 站页码'} type="number" min={1} max={p?.pages} value={s.page||''} onChange={e=>edit(s,{page:Number(e.target.value)})}/>页 / {p?.pages||0}</label>
         </div>
         {!!jumps?.length&&<div className="jumpChoices"><BookMarked/>{jumps.map((j,index)=>
           <button key={index} title={j.comment} aria-pressed={s.page===j.page} onClick={()=>edit(s,{page:j.page,question:s.question&&!jumps.some(t=>t.comment===s.question)?s.question:j.comment})}>P{j.page}</button>)}
         </div>}
         <label className="labField">小标题<input placeholder="例如核对图中的证据流向" value={s.heading} maxLength={130} onChange={e=>edit(s,{heading:e.target.value})}/></label>
         <label className="labField">要核对的问题<textarea rows={2} maxLength={1200} placeholder="点上方页码可以带入已有精读提示" value={s.question} onChange={e=>edit(s,{question:e.target.value})}/></label>
        </section>
       })}
     </div>}
     {error}
 </Sheet>
}
