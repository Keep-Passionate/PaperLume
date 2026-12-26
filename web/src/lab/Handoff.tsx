import {useContext,useEffect,useState} from 'react'
import {ArrowUpRight,BookOpen,Check,ChevronRight,Copy,Feather,FileQuestion,Inbox,LockKeyhole,Route,SquareTerminal} from 'lucide-react'
import {call,explain,notify} from '../bridge'
import {Reading} from '../catalog'
import {lab,labels,useDesk,type DraftCard,type ItemKind} from './types'
import {Blank,Busy,Sheet} from './Sheet'
import './handoff.css'

const areas={project:'项目概览',reading:'精读',writing:'写作',tasks:'待办'}
type Area=keyof typeof areas
type Preview={
 project:{id:string;title:string;focus:string};area:Area
 last?:{paper:string;title:string;page:number;pages:number}
 next?:{route:string;paper:string;position:number;heading:string;question:string;article:string;page:number}
 missing:{paper:string;title:string}[];drafts:DraftCard[]
 items:{id:string;kind:ItemKind;title:string;answered:boolean;state:string}[]
}
export function Handoff(){
 const {active,show,write,open,projectPapers,revision}=useDesk()
 const {catalog}=useContext(Reading)
 const project=active!.id
 const [area,choose]=useState<Area>('project'),[data,load]=useState<Preview>(),[prompt,prepare]=useState(''),[error,warn]=useState('')
 const [copied,mark]=useState(false)
 const summary=data?.project.id===project&&data.area===area?data:undefined
 useEffect(()=>{
   let live=true
   warn('');mark(false);prepare('')
   void Promise.all([lab<Preview>('handoff',{project,area}),call<string>('handoffPrompt',{project,area})])
     .then(([value,text])=>{if(live){load(value);prepare(text)}})
     .catch(e=>{if(live)warn(explain(e))})
   return ()=>{live=false}
 },[area,project,revision])
 async function transfer(newChat:boolean){
   if(!summary||!prompt)return
   try{
    if(newChat){
      await call('prefillHandoff',{project,area})
      notify('已请求预填指令，在 Codex 中确认后发送。')
    }else{
      await call('copy',{text:prompt})
      mark(true)
      notify('已复制交接指令，可粘贴到现有对话。')
    }
   }catch(e){notify(explain(e))}
 }
 function resume(id:string,page:number){
   const paper=projectPapers.find(p=>p.id===id)
   if(paper)open(paper,page)
 }
 const last=summary?.last,next=summary?.next
 const code=(id:string,title:string)=>catalog[id]?.code||title
 return <Sheet title="继续研究" wide actions={<button className="labOption" onClick={()=>show({view:'codex'})}><SquareTerminal/>联动设置</button>}
   foot={<>
    <button className="secondary" disabled={!summary||!prompt} onClick={()=>transfer(false)}>{copied?<Check/>:<Copy/>}{copied?'已复制':'复制指令'}</button>
    <span className="space"/>
    <button className="primary" disabled={!summary||!prompt} onClick={()=>transfer(true)}><ArrowUpRight/>预填新对话</button>
   </>}>
   <div className="labPills">{(Object.keys(areas) as Area[]).map(k=>
     <button key={k} aria-pressed={area===k} onClick={()=>choose(k)}>{areas[k]}</button>)}</div>
   {error?<div className="labMessage">{error}</div>:!summary?<Busy/>:
    <div key={area} className="resumeSheet">
      <div className="resumeHead">
        <div><h3>{summary.project.title}</h3>
        {!!summary.project.focus&&<p>{summary.project.focus}</p>}</div>
        <svg viewBox="0 0 120 84" aria-hidden="true">
          <g transform="translate(60 42) rotate(-27)">
            {Array.from({length:11},(_,n)=><ellipse key={n} rx="49" ry="16" transform={'rotate('+(n*8-40)+')'}/>)}
            <circle r="3.5" cx="48" cy="3"/><circle r="2.1" cx="-48" cy="-2"/>
          </g>
        </svg>
      </div>
      <div className="resumeBody">
       {(last||next)&&<h4><BookOpen/>阅读位置</h4>}
       {last&&<button className="resumeEntry" onClick={()=>resume(last.paper,last.page)}>
        <span><small>上次读到</small><b>{code(last.paper,last.title)}</b></span>
        <code>{last.page} / {last.pages} 页</code><ChevronRight/></button>}
       {next&&<button className="resumeEntry" onClick={()=>show({view:'trail',id:next.route})}>
         <span><small>精读第 {next.position} 站 · {code(next.paper,next.article)} · 第 {next.page} 页</small>
         <b>{next.heading}</b><em>{next.question}</em></span><Route/></button>}
       {!!summary.missing.length&&<div className="resumeMissing"><FileQuestion/>待补全文
         {summary.missing.map(p=><button key={p.paper} title={p.title} onClick={()=>show({view:'resources',paper:p.paper})}>{code(p.paper,p.title)}</button>)}
       </div>}
       {!!summary.drafts.length&&<h4><Feather/>最近稿件</h4>}
       {summary.drafts.map(d=><button className="resumeEntry" key={d.id} onClick={()=>write(d.id)}>
         <span><b>{d.title}</b><small>{d.managed?'协作稿':'手工稿'}</small></span><code>第 {d.revision} 版</code><ChevronRight/></button>)}
       {['待处理','最近已回复','研究决定'].map((name,i)=>{
          const items=summary.items.filter(t=>(t.kind==='decision'?2:t.state==='done'?1:0)===i)
          return items.length?<section key={name}><h4><Inbox/>{name}</h4>
            {items.map(t=><button className="resumeEntry" key={t.id} onClick={()=>show({view:'record',id:t.id})}>
            <span><small>{labels[t.kind]}{t.answered&&t.state==='open'?' · 已有回复，仍待处理':''}</small><b>{t.title}</b></span><ChevronRight/></button>)}
          </section>:null
       })}
       {!last&&!next&&!summary.missing.length&&!summary.drafts.length&&!summary.items.length&&<Blank>当前范围还没有可交接的内容。</Blank>}
      </div>
      <div className="resumePrivacy">
        <p><LockKeyhole/>仅预填项目短名、范围和只读指令。发送后，Codex 可查询当时的摘要，内容随进度更新。</p>
        <p>摘要不含稿件正文、私库文件、批注、代码选段或仅本机记录。选择范围仅控制本次查询，不会改变其他工具权限。</p>
        <details><summary>预览将复制或预填的指令</summary><p>{prompt}</p></details>
      </div>
    </div>}
 </Sheet>
}
