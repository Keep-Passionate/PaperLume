import {useContext,useEffect,useRef,useState} from 'react'
import {Paperclip,ArrowRight,BookOpen,CheckCheck,ChevronDown,ChevronRight,ExternalLink,FilePenLine,FileText,GitCompareArrows,MessagesSquare,Network,Route,SquareTerminal,StickyNote} from 'lucide-react'
import {Reading,short,sourceLink} from '../catalog'
import {call,explain,notify} from '../bridge'
import {Blank,Busy,Sheet} from './Sheet'
import {age,lab,labels,type ItemKind,useDesk} from './types'
import {ProjectBrief} from './ProjectBrief'
import './arrivals.css'

type Delivery={
 seq:number;kind:'resource'|'paper'|'compare'|'cite'|'draft'|'route'|'record';target:string;related:string
 revision:number;created:string;seen:boolean;title:string;item:ItemKind|''
}
const scopes={all:'全部',unseen:'未读',paper:'文献与路线',draft:'稿件',record:'讨论与素材'}
const icons={resource:Paperclip,paper:BookOpen,compare:GitCompareArrows,cite:Network,draft:FileText,route:Route,record:StickyNote}
const types={resource:'补充资料',paper:'入库与导读',compare:'横向对比',cite:'纵向引用',draft:'协作稿',route:'精读路线',record:'素材'}
const date=(iso:string)=>new Date(iso).toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'})

// Keep adjacent resources together without acknowledging unopened deliveries.
// A day boundary, project filter, or a different kind of delivery ends a batch.
function batches(rows:Delivery[]){
 const groups:Delivery[][]=[]
 let last:Delivery[]|undefined
 for(const row of rows){
   if((row.kind==='resource'||row.kind==='paper'&&row.related==='brief')&&last?.[0].kind===row.kind&&(row.kind!=='paper'||last[0].related==='brief')&&date(row.created)===date(last[0].created)){
     last.push(row)
   }else{
     last=[row];groups.push(last)
   }
 }
 return groups.flatMap(group=>group.length>=4?[group]:group.map(row=>[row]))
}

export function Arrivals(){
 const {active,show,acknowledge,write,open,projectPapers,revision,overview}=useDesk()
 const {catalog,graph}=useContext(Reading)
 const project=active!.id
 const [scope,choose]=useState<keyof typeof scopes>('all')
 const [rows,display]=useState<Delivery[]>(),[expanded,expand]=useState(0)
 const [busy,wait]=useState(false),[more,next]=useState(false),[error,warn]=useState('')
 const request=useRef(0)
 async function load(before=0){
   const id=++request.current
   warn('');wait(true)
   try{
     const result=await lab<{rows:Delivery[];more:boolean}>('arrivals',{project,scope,before,limit:40})
     if(id!==request.current)return
     display(prev=>before?[...(prev||[]),...result.rows]:result.rows)
     next(result.more)
   }catch(e){if(id===request.current)warn(explain(e))}
   finally{if(id===request.current)wait(false)}
 }
 useEffect(()=>{void load();return ()=>{request.current++}},[project,scope,revision])
 function mark(row:Delivery,through=false){
   if(row.seen&&!through)return
   void acknowledge(row.seq,through).then(()=>{
     display(old=>old?.map(r=>r.seq===row.seq||through&&r.seq<=row.seq?{...r,seen:true}:r))
   }).catch(e=>notify(explain(e)))
 }
 function activate(r:Delivery){
   mark(r)
   if(r.kind==='resource')return show({view:'resources',paper:r.target,id:r.related})
   if(r.kind==='record')return show({view:'record',id:r.target})
   if(r.kind==='route')return show({view:'trail',id:r.target})
   if(r.kind==='draft')return write(r.target,r.related)
   if(r.kind==='paper')return expand(v=>v===r.seq?0:r.seq)
   const p=projectPapers.find(p=>p.id===r.target)
   if(p){show();graph(p)}else notify('本项目中已找不到这篇论文。')
 }
 const code=(target:string)=>catalog[target]?.code||projectPapers.find(p=>p.id===target)?.title||'论文'
 return <Sheet title="Codex 回传" wide actions={<button className="labOption" title="查看联动设置" onClick={()=>show({view:'codex'})}><SquareTerminal/> 联动</button>}
  foot={<><button className="secondary" onClick={()=>show({view:'records'})}><MessagesSquare/>查看讨论</button><div className="space"/>
   <button className="secondary" disabled={busy||scope!=='all'||!rows?.length||!overview?.unseen}
     title={scope==='all'?'标记本次打开列表以前的回传':'请切换到全部后操作'} onClick={()=>rows?.length&&mark(rows[0],true)}><CheckCheck/>全部已读</button></>}>
  <div className="labPills">
    {(Object.keys(scopes) as (keyof typeof scopes)[]).map(k=>
       <button key={k} aria-pressed={k===scope} onClick={()=>{
         if(k!==scope){choose(k);display(undefined);next(false);expand(0)}
       }}>{scopes[k]}</button>
    )}
  </div>
  {error&&<p className="labMessage">{error}</p>}
  {!rows&&busy?<Busy/>:rows&&!rows.length?<Blank>{scope==='all'?'Codex 写入当前项目后，可以从这里回到对应的稿件、论文或讨论。':scope==='unseen'?'回传都看过了。':'还没有这类回传。'}</Blank>:null}
  <div className="arrivalLog">
   {batches(rows||[]).map((group,i,groups)=>{
     const head=group[0],batch=group.length>=4
     const unseen=group.filter(x=>!x.seen).length
     const papers=batch?[...new Set(group.map(x=>x.target))]:[]
     const content=group.map(r=>{
     const Icon=r.item==='proposal'?FilePenLine:r.item==='answer'?MessagesSquare:icons[r.kind]
     const label=r.related==='brief'?'项目导读 · 第 '+r.revision+' 版':r.item?labels[r.item]:types[r.kind]
     const p=r.kind==='paper'?projectPapers.find(p=>p.id===r.target):undefined
     const summary=p&&catalog[p.id],link=p&&sourceLink(p,catalog)
     const isOpen=r.seq===expanded
     const title=r.kind==='compare'||r.kind==='cite'?code(r.target)+(r.kind==='compare'?'  ↔  ':'  →  ')+code(r.related):p?short(p,catalog):r.title
     return <div key={r.seq} className="arrivalEntry">
       <button className={'arrivalRow'+(!r.seen?' fresh':'')} title={r.title} onClick={()=>activate(r)}
          aria-expanded={r.kind==='paper'?isOpen:undefined}>
        <i><Icon/></i><span><small>{label}{r.kind==='draft'?' · 第 '+r.revision+' 版':''}{summary?.jumps?.length?' · '+summary.jumps.length+' 处精读':''}</small><b>{title}</b></span>
        <time dateTime={r.created} title={new Date(r.created).toLocaleString('zh-CN')}>{age(r.created)}</time>
        {isOpen?<ChevronDown/>:r.kind==='paper'?<ChevronRight/>:<ArrowRight/>}
       </button>
       {isOpen&&p&&<article className="arrivalGuide">
          <h3>{p.title}</h3><ProjectBrief paper={p}/><p>{summary?.summary||p.abstract||'这篇论文还没有导读。'}</p>
          {p.hasPdf&&summary?.jumps?.map((jump,j)=><button key={j} onClick={()=>open(p,jump.page)}>
             <code>P. {jump.page}</code><span>{jump.comment}</span>
          </button>)}
          <footer>{p.hasPdf&&<button className="secondary" onClick={()=>open(p)}><BookOpen/>打开论文</button>}
          {link&&<button className="secondary" onClick={()=>call('link',{url:link})}>原始链接<ExternalLink/></button>}</footer>
       </article>}
     </div>
     })
     return <div key={head.seq} className="arrivalGroup">
       {(!i||date(groups[i-1][0].created)!==date(head.created))&&<h4>{date(head.created)}</h4>}
       {batch?<details className="arrivalBatch">
         <summary className={'arrivalRow'+(unseen?' fresh':'')}>
           <i>{head.kind==='paper'?<BookOpen/>:<Paperclip/>}</i>
           <span><small>{papers.length} 篇论文 · {group.length} 份{head.kind==='paper'?'项目导读':'补充资料'}{unseen?' · '+unseen+' 份未读':''}</small>
             <b>{papers.slice(0,4).map(code).join('、')}{papers.length>4?' 等':''}</b></span>
           <time dateTime={head.created}>{age(head.created)}</time><ChevronRight/>
         </summary>
         <div>{content}</div>
       </details>:content}
     </div>
   })}
  </div>
  {more&&rows?.length?<button className="labMore" disabled={busy} onClick={()=>load(rows.at(-1)!.seq)}>更早的回传<ChevronDown/></button>:null}
 </Sheet>
}
