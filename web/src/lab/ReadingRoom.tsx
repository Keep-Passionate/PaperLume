import {useContext,useEffect,useMemo,useState} from 'react'
import {Columns2,ArrowRight,ArrowUpRight,BookMarked,BookOpen,ChevronDown,ChevronRight,ExternalLink,FileText,Layers,MessageCircle,MessagesSquare,Plus,Quote,SquareTerminal,Waypoints} from 'lucide-react'
import {Reading,citation,short,sourceLink} from '../catalog'
import {call,explain,notify} from '../bridge'
import type {Paper} from '../types'
import {lab,useDesk,age,labels,type RecordItem} from './types'
import {Menu} from '../ui'
import type {PdfSelection} from '../pdf/PdfView'
import {ProjectBrief} from './ProjectBrief'
import './reading.css'

type Props={paper:Paper;page:number;selection:PdfSelection|null;go:(n:number,text?:string)=>void}
export default function ReadingRoom({paper,page,selection,go}:Props){
 const {active,projects,activate,overview,projectPapers,show,revision}=useDesk()
 const {catalog,graph}=useContext(Reading)
 const name=short(paper,catalog)
 const guide=catalog[paper.id]
 const [rows,list]=useState<RecordItem[]>([]),[groups,affiliations]=useState<string[]>([])
 const [issue,warn]=useState('')
 const source=sourceLink(paper,catalog)
 const scope=useMemo(()=>({label:'本篇讨论 · '+name,paper:paper.id}),[name,paper.id])
 const linked=!!overview?.papers.includes(paper.id)
 useEffect(()=>{
   let live=true
   void lab<string[]>('membership',{paper:paper.id}).then(v=>{if(live)affiliations(v)}).catch(()=>{})
   return ()=>{live=false}
 },[revision,paper.id,linked])
 useEffect(()=>{
   let live=true
   list([]);warn('')
   if(active&&linked)void lab<RecordItem[]>('records',{project:active.id,paper:paper.id,limit:4})
     .then(v=>{if(live)list(v)}).catch(e=>{if(live)warn(explain(e))})
   return ()=>{live=false}
 },[active?.id,revision,paper.id,linked])
 function capture(kind:'evidence'|'question',guideTask=false){
   if(!active){show({view:'project',create:true});return}
   const quote=selection?.text||''
   if(quote.length>24000){notify('请先缩短选区。');return}
   show({view:'capture',seed:{kind,paper:paper.id,page:selection?.page||page,quote,
     ...(kind==='evidence'?{title:(name+' · 第 '+(selection?.page||page)+' 页').slice(0,190),body:quote}:{}),
     ...(guideTask?{title:('为 '+name+' 补充导读').slice(0,190),
       body:'结合项目问题说明这篇文章的用途、证据和局限。请核对原文和物理页码，为现有论文条目补齐中文导读。用 paperlume_search 查阅项目导读，仅在缺失时用 paperlume_brief 写入，避免重复收录。'}:{})}})
 }
 const summary=guide?.summary||paper.abstract
 return <div className="bodyPane readRoom">
  <header>
    {active?<Menu label="切换正在研读的项目" cls="roomProject" align="left" trigger={<><Layers/>{active.title}<ChevronDown/></>}>{()=> <>
      {projects.map(p=><button key={p.id} disabled={p.id===active.id} onClick={()=>activate(p.id)}>{p.title}{groups.includes(p.id)&&<BookMarked/>}</button>)}
      <hr/><button onClick={()=>show({view:'membership',papers:[paper]})}><Plus/>管理所属项目</button>
    </>}</Menu>:<button className="roomProject" onClick={()=>show({view:'project',create:true})}><Plus/>创建科研项目</button>}
    <span className="space"/><span className="roomPage">P. {page}</span>
  </header>
  {active&&!linked&&overview&&<button className="roomJoin" onClick={()=>show({view:'membership',papers:[paper]})}>
    <Plus/>把这篇论文加入当前项目<ChevronRight/></button>}
  <div className="roomTitle">{overview?.questions?.[paper.id]?name:guide?.headline||name}</div>
  <small>{citation(paper)}{source&&<button onClick={()=>call('link',{url:source})}>原文<ExternalLink/></button>}</small>
  {linked&&<ProjectBrief paper={paper} go={go}/>}
  {summary&&<p className="roomSummary">{summary}</p>}
  {!!guide?.focus?.length&&<div className="roomFocus">{guide.focus.slice(0,5).map((s,i)=><p key={i}><span>{i+1}</span>{s}</p>)}</div>}
  {!guide&&<button className="roomJoin" onClick={()=>capture('question',true)}><SquareTerminal/>请 Codex 补充中文导读<ArrowUpRight/></button>}
  {active&&<>
    <div className="roomCollab">
     {selection&&<blockquote>{selection.text.slice(0,196)}{selection.text.length>196?'…':''}</blockquote>}
     <div><button className="primary" onClick={()=>capture('question')}><MessagesSquare/>{selection?'追问选段':'问 Codex'}</button>
       <button className="secondary" onClick={()=>capture('evidence')}><Quote/>{selection?'收录选段':'记录证据'}</button></div>
    </div>
    {linked&&projectPapers.some(t=>t.id!==paper.id&&t.hasPdf)&&<button className="roomJoin" onClick={()=>show({view:'compare',left:paper.id,leftPage:page})}>
      <Columns2/>与项目内另一篇原文对读<ChevronRight/></button>}
    {linked&&<section className="roomItems">
      <button className="roomHeading" onClick={()=>show({view:'records',scope})}>本文讨论与素材 <ArrowUpRight/></button>
      {!rows.length&&!issue&&<p>提问和证据会跟随这篇论文，保留原始页码。</p>}
      {issue&&<p>{issue}</p>}
      {rows.map(r=><button key={r.id} className="roomComment" onClick={()=>show({view:'record',id:r.id,scope})}>
       {r.kind==='question'||r.kind==='answer'?<MessageCircle/>:<FileText/>}<div><b>{r.title}</b>
       <small>{r.author==='codex'?'Codex':'我'} · {labels[r.kind]}{r.page?' · P'+r.page:''} · {age(r.updated)}</small></div>
       {r.state==='open'?<i/>:<ChevronRight/>}
      </button>)}
    </section>}
  </>}
  {!!guide?.jumps?.length&&<div className="roomSteps">
    <strong><BookOpen/>精读顺序</strong>
    {guide.jumps.map((j,i)=><button key={i} onClick={()=>go(j.page)} aria-current={page===j.page?'page':undefined}>
      <b>P{j.page}</b><span>{j.comment}</span><ArrowRight/></button>)}
  </div>}
  <button className="roomGraph" onClick={()=>graph(paper)}><Waypoints/>查看引用与横向对照<ArrowUpRight/></button>
  {guide?.provenance&&<details><summary>导读依据</summary><p>{guide.provenance}</p></details>}
 </div>
}
