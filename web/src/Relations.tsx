import {useState,useEffect,useLayoutEffect,useContext,useRef,useMemo} from 'react'
import {Columns2,SquareTerminal,Layers2,ArrowLeft,ArrowLeftRight,ArrowRight,ArrowUp,ArrowUpRight,BookOpen,BookMarked,ChartColumn,Check,ChevronDown,ChevronLeft,ChevronRight,Compass,ExternalLink,FileText,FlaskConical,GitFork,Link2,ListChecks,Loader2,LocateFixed,Network,NotebookPen,Plus,Scale,Search,ScanSearch,Table2,Timer,X} from 'lucide-react'
import type {Paper} from './types'
import {Reading,readData,short,sourceLink,citation,type Edge} from './catalog'
import {Button,Modal,Select,Menu} from './ui'
import {lab,useDesk} from './lab/types'
import {saveCurrent,mergeFields,groupPapers,type FieldSet,type FieldConflict,type ShelfEntry} from './graphScope'
import {call,notify,explain} from './bridge'
import NetworkMap from './NetworkMap'
import PathView from './PathView'
import {Route} from 'lucide-react'
import './graph.css'

interface Props {papers:Paper[];focus:string;set:(s:string)=>void;open:(p:Paper,page?:number)=>void;startIds?:string[]}
type Criteria=Record<string,Record<string,string>>
const dimensions=['研究问题','方法与证据单元','对照基线','数据与指标','成本与局限']
const rowIcons=[BookMarked,ScanSearch,FlaskConical,Scale,ChartColumn,Timer,LocateFixed,ArrowLeftRight,NotebookPen]
// Restrict automatic links to explicit, in-range physical pages in saved notes.
// Ignore printed proceedings pagination and bare numbers in figures, venues and DOIs.
function firstPage(note:string,paper:Paper){
 if(!paper.hasPdf||!Number.isInteger(paper.pages)||paper.pages<1||!note)return
 for(const m of note.matchAll(/第\s*(\d{1,5})\s*(?:[–—~至-]\s*\d{1,5}\s*)?页/g)){
   const page=Number(m[1])
   if(!page||page>paper.pages)continue
   const before=note.slice(Math.max(0,m.index-50),m.index).split(/[。；;\n]/).at(-1)!
   const after=note.slice(m.index+m[0].length,m.index+m[0].length+18)
   const physical=/(?:pdf|物理|文件)\s*(?:原文|物理页码|物理|页码)?\s*[:：]?\s*$/i.test(before)
   if(!physical&&(/论文集|会议|会刊|期刊|出版|印刷|刊物|卷期|原刊|书目|proceedings|proc\.|\b(?:ACL|EMNLP|AAAI|CVPR|ICML|ICLR|KDD|SIGIR|CIKM|NeurIPS|NAACL)\b/i.test(before)||/^\s*[（(]?\s*(?:会议|论文集|期刊|印刷|原刊|出版|proceedings)/i.test(after)))continue
   return {page,index:m.index,label:m[0]}
 }
}
const edgeId=(e:Edge)=>e.kind==='compare'?[e.from,e.to].sort().join('.'):[e.from,e.to].join('>')
const opposite=(e:Edge,id:string)=>e.from===id?e.to:e.from
type RefFound={page:number;text:string;match:'title'|'doi'|'excerpt'}
const noteFor={located:'文后题名已定位',notIndexed:'暂无可检索文字',partial:'已核对前 500 页，暂未定位',noHeading:'未识别文后参考文献标题',notLocated:'文后未匹配到完整题名或 DOI'}
type PairTrace={state:keyof typeof noteFor;mention?:RefFound;reference?:RefFound;checkedPages:number}
function ReferenceCheck({edge,source,target}:{edge:Edge;source:Paper;target:Paper}){
 const desk=useDesk()
 const {catalog}=useContext(Reading)
 const [data,update]=useState<PairTrace>(),[busy,wait]=useState(false),[visible,expand]=useState(false)
 async function inspect(){
   if(busy)return
   if(data){expand(v=>!v);return}
   wait(true)
   try{
     const value=await lab<PairTrace>('citation',{from:edge.from,to:edge.to})
     update(value);expand(true)
   }catch(e){notify(explain(e))}finally{wait(false)}
 }
 const reveal=(v:RefFound)=>desk.open(source,v.page,undefined,undefined,{highlight:v.text})
 return <div className="refTrace">
   <button className="traceTrigger" onClick={inspect} aria-expanded={visible} disabled={busy}>
     {busy?<Loader2 className="spin"/>:<ScanSearch/>}
     {busy?'正在核对…':!visible?'核对文后出处':'收起核对'}<span className="space"/>
     {data?.reference&&<small>p.{data.reference.page}</small>}<ChevronRight/>
   </button>
   {visible&&data&&<div className="traceBody">
    <small>{short(source,catalog)} · 引用位置</small>
    {data.mention?<button className="tracePoint" title="在引用方 PDF 中定位原句" onClick={()=>reveal(data.mention!)}><b>P{data.mention.page}</b><span>{data.mention.text}</span><ArrowUpRight/></button>:
     <p>没有可定位的引句。请核对版本与页码。</p>}
    <small>{short(target,catalog)} · 在上文参考文献中的条目</small>
    {data.reference?<button className="tracePoint" title="跳至引用方的文后参考文献" onClick={()=>reveal(data.reference!)}><b>P{data.reference.page}</b><span>{data.reference.text}</span><ArrowUpRight/></button>:
      <p>{noteFor[data.state]}。断词、扫描页或版本差异可能影响定位。</p>}
    <small>{data.reference?'请确认作者、年份或编号对应。':'可打开原文人工核对。'}仅查本地索引，不改变关系。</small>
   </div>}
 </div>
}
function readOrigin(e:Edge){return {verified:'已核对原文',curated:'阅读建议',manual:'手动关联',candidate:'待核实'}[e.origin]}

// The host stores a whole graph value per key. Serialize edits across screen remounts
// and apply each to the latest committed value, including other recently confirmed edges.
let graphWrites:Promise<void>=Promise.resolve()
function revise<T>(key:string,empty:T,update:(current:T)=>T){
  const result=graphWrites.then(()=>saveCurrent(
    ()=>call<string>('getSetting',{key}),(expected,value)=>call<boolean>('setting',{key,value,expected}),
    empty,update))
  graphWrites=result.then(()=>{},()=>{})
  return result
}
export default function Relations({papers:library,focus,set,open,startIds}:Props){
 const desk=useDesk()
 const projects=desk?.projects
 const [members,membership]=useState<ShelfEntry[]>([])
 const [scope,limit]=useState('')
 const groups=useMemo(()=>groupPapers(library,members),[library,members])
 const options=useMemo(()=>[
    {id:'*',title:'全部论文',count:library.length},
    ...(projects||[]).map(p=>({id:p.id,title:p.title,count:groups.get(p.id)?.length||0})),
    {id:'&',title:'跨项目共读',count:groups.get('&')?.length||0}
 ].filter(x=>x.count),[groups,projects])
 const current=options.find(e=>e.id===scope)||options[0]
 const papers=groups.get(current?.id)||library
 const [conflicts,resolve]=useState<FieldConflict[]>([])
 const baseline=useRef<{before:FieldSet;initial:FieldSet}>({before:{},initial:{}})
 const editor=useRef<HTMLFormElement>(null)
 const {catalog}=useContext(Reading)
 const [links,setLinks]=useState<Edge[]>([]),[criteria,changeCriteria]=useState<Criteria>({})
 const [mode,change]=useState<'cite'|'compare'|'network'|'path'>(startIds?.length?'compare':'cite')
 const [choose,toggle]=useState(false),[add,creating]=useState(false),[discover,browse]=useState(false),[pending,start]=useState(false)
 const [editing,edit]=useState<Paper|null>(null),[other,pick]=useState(''),[basis,write]=useState(''),[page,locate]=useState('')
 const [kind,define]=useState('cite'),[q,search]=useState(''),[candidates,show]=useState<Edge[]>([]),[error,warn]=useState('')
 const [extra,select]=useState<string[]>(startIds?.slice(1,4)||[]),[remove,ask]=useState<Edge|null>(null)
 const [draft,pair]=useState<string[]|null>(null)
 const [capacity,fit]=useState(3),[offset,shift]=useState([0,0])
 const [history,trace]=useState<string[]>([]),[highlight,mark]=useState('')
 const [ready,load]=useState(false)
 const [saving,setSaving]=useState<string[]>([]),[editingBusy,setEditingBusy]=useState(false)
 const cards=useRef<HTMLDivElement>(null)
 const byId=useMemo(()=>new Map(papers.map(p=>[p.id,p])),[papers])
 const p=byId.get(focus)||papers[0]
 const id=p?.id
 const name=(p:Paper)=>short(p,catalog)
 const active=links.filter(e=>e.origin!=='candidate'&&(e.from===id||e.to===id)&&byId.has(e.from)&&byId.has(e.to))
 const refs=active.filter(e=>e.kind==='cite'),comp=active.filter(e=>e.kind==='compare')
 const cited=refs.filter(e=>e.from===id),citing=refs.filter(e=>e.to===id)
 const partners=extra.filter(k=>k!==id&&byId.has(k))
 const selected=[p,...partners.map(k=>byId.get(k)!)].filter(Boolean)
 const recommended=new Set(comp.map(e=>opposite(e,id)))
 const inScope=(slug?:string)=>!!slug&&selected.every(p=>groups.get(slug)?.some(t=>t.id===p.id))
 const assignment=selected.length<2?undefined:projects?.find(r=>r.id===current?.id&&inScope(r.id))
    ||(inScope(desk?.active?.id)?desk?.active:projects?.find(r=>inScope(r.id)))
 function canRead(a:Paper,b:Paper){
   return a.hasPdf&&b.hasPdf&&desk?.overview?.papers.includes(a.id)&&desk.overview.papers.includes(b.id)
 }
 function compareTask(){
   if(!assignment)return
   desk.show({view:'capture',seed:{kind:'question',project:assignment.id,paper:id,
    title:('对照 '+selected.map(t=>name(t)).join('、')).slice(0,168),
    quote:selected.map(p=>name(p).slice(0,130)+'  ·  '+citation(p).slice(0,80)+'\npaperlume://paper/'+p.id).join('\n\n'),
    body:'这几篇论文分别在解决什么问题？请对照证据单位、关键假设、对照基线、指标与成本。指出可以公平比较和不能直接比较的地方。逐条注明原文页码，只有题录的地方标为待核。请将中文答复写回这里。'}})
 }
 const results=useMemo(()=>{
   if(!choose&&!add&&!draft)return []
   const term=q.trim().toLowerCase()
   if(!term)return papers
   const exact=(t:Paper)=>Number(short(t,catalog).toLowerCase()===term||t.title.toLowerCase()===term)
   return papers.filter(it=>[it.title,it.authors,...it.tags,short(it,catalog)].join(' ').toLowerCase().includes(term))
    .sort((a,b)=>exact(b)-exact(a))
 },[papers,catalog,q,choose,add,draft])
 const catalogEntry=catalog[id]
 const peers=(id:string,all:Edge[])=>all.filter(e=>e.kind==='compare'&&(e.from===id||e.to===id)).map(e=>opposite(e,id)).filter(i=>byId.has(i))
 const initial=useRef(true)
 const sequence=useRef(0)
 const sizes=projects?.map(p=>p.id+':'+p.papers).join(',')
 useEffect(()=>{
   let live=true
   const at=++sequence.current
   graphWrites.then(()=>Promise.all([readData<Edge[]>('graph.edges',[]),readData<Criteria>('graph.criteria',{}),
    projects?.length?lab<ShelfEntry[]>('shelves'):Promise.resolve([])])).then(([edges,data,entries])=>{
     if(!live||at!==sequence.current)return
     setLinks(edges);changeCriteria(data);membership(entries)
     if(initial.current){
       initial.current=false
       const own=entries.filter(t=>t.project===desk?.active?.id)
       const needs=startIds?.length?startIds:focus?[focus]:[]
       const group=own.length&&needs.every(v=>own.some(t=>t.paper===v))
       limit(group?own[0].project:'*')
       const target=focus||(group?own[0].paper:id)
       if(!startIds?.length)select(peers(target,edges).filter(peer=>!group||own.some(t=>t.paper===peer)).slice(0,3))
     }
     load(true)
   }).catch(err=>{if(live)warn(explain(err))})
   return ()=>{live=false}
 },[desk?.revision,sizes])
 useEffect(()=>{if(ready&&!startIds?.length){select(peers(id,links).slice(0,3));mark('')}},[id])
 function scopeGraph(key:string){
   const next=groups.get(key)
   if(!next?.length||key===current?.id)return
   const allowed=new Set(next.map(p=>p.id))
   const center=allowed.has(id)?id:next[0].id
   set(center);limit(key);trace([]);mark('');shift([0,0])
   select(links.filter(e=>e.kind==='compare'&&(e.from===center||e.to===center)).map(e=>opposite(e,center)).filter(k=>allowed.has(k)).slice(0,3))
 }
 useLayoutEffect(()=>{
   const box=cards.current
   if(!box)return
   function measure(){
     if(box?.clientWidth)fit(Math.max(1,Math.floor((box.clientWidth-18)/214)))
   }
   measure()
   const observer=new ResizeObserver(measure)
   observer.observe(box)
   return ()=>observer.disconnect()
 },[mode,ready,!!p])
 useLayoutEffect(()=>{shift([0,0]);mark('');cards.current?.scrollTo(0,0)},[id,mode,capacity])
 function step(next:string,remember=true){
   if(id!==next){if(remember)trace(old=>[...old.slice(-15),id]);set(next)}
   toggle(false);search('');cards.current?.scrollTo(0,0)
 }
 async function persist(e:Edge,remove=false){
   const key=edgeId(e)
   if(saving.includes(key))return false
   setSaving(current=>[...current,key]);warn('')
   try{
     const next=await revise<Edge[]>('graph.edges',[],current=>{
       if(remove)return current.filter(v=>edgeId(v)!==key)
       if(current.some(v=>edgeId(v)===key))throw Error('这条关系已经存在。')
       return [...current,e]
     })
     sequence.current++;setLinks(next)
     return true
   }catch(err){warn(explain(err));return false}
   finally{setSaving(current=>current.filter(k=>k!==key))}
 }
 async function save(e:Edge){
   if(e.from===e.to||!e.from||!e.to){warn('请选择两篇不同的论文。');return}
   if(!await persist(e))return
   if(add)creating(false)
   show(old=>old.filter(t=>edgeId(t)!==edgeId(e)))
   if(e.kind==='compare')select(current=>[opposite(e,id),...current.filter(i=>i!==opposite(e,id))].slice(0,3))
   if(mode!=='network')change(e.kind)
   notify('已保存论文关系')
 }
 function form(){
   pick('');write('');define(mode==='network'?'cite':mode);locate('');warn('');search('');creating(true)
 }
 async function discoverLinks(){
   start(true);browse(true);warn('');show([])
   try{
     const r=await call<Edge[]>('discover',{paperId:id})
     show(r.filter(e=>!links.some(l=>edgeId(e)===edgeId(l))&&byId.has(e.from)&&byId.has(e.to)))
   }catch(err){warn(explain(err))}finally{start(false)}
 }
 function list(selecting:boolean){
   return <>
     <div className="search"><Search/><input autoFocus placeholder="查找文献标题、作者或标签" value={q} onChange={e=>search(e.target.value)}/></div>
     <div className="selectPapers">{results.filter(t=>!selecting||t.id!==id).slice(0,120).map(t=>
       <button key={t.id} className={(selecting?other===t.id:id===t.id)?'on':''} onClick={()=>selecting?pick(t.id):step(t.id)}><span><b>{name(t)}</b><small>{t.title}</small></span>{(selecting?other===t.id:id===t.id)&&<Check/>}</button>)}
      {!results.length&&<p className="hint">没有找到相关论文</p>}</div>
    </>
 }
 function currentOffset(list:Edge[],lane:number){
   const final=Math.floor(Math.max(0,list.length-1)/capacity)*capacity
   return Math.min(offset[lane],final)
 }
 function turn(lane:number,at:number){
   shift(value=>value.map((n,i)=>i===lane?at:n))
 }
 function highlightEvidence(e:Edge){
   mark(edgeId(e))
   if(e.kind!=='cite')return
   const lane=e.from===id?0:1,list=lane?citing:cited
   const index=list.indexOf(e),start=currentOffset(list,lane)
   if(index<start||index>=start+capacity)turn(lane,Math.floor(index/capacity)*capacity)
 }
 function lane(edges:Edge[],out:boolean){
   const i=out?0:1,start=currentOffset(edges,i)
   const group=edges.slice(start,start+capacity)
   const label=out?'引用的前序文献':'引用这篇的文献'
   return <div className={'lane '+(out?'before':'after')}>
    <div className="laneLabel">
     <ArrowUp/>{label}<small>{edges.length}</small>
     {edges.length>capacity&&<div className="lanePager">
       <Button label={'上一组'+label} disabled={!start} onClick={()=>turn(i,Math.max(0,start-capacity))}><ChevronLeft/></Button>
       {start+1}–{start+group.length}
       <Button label={'下一组'+label} disabled={start+capacity>=edges.length} onClick={()=>turn(i,start+capacity)}><ChevronRight/></Button>
     </div>}
    </div>
    <div className="nodeList">
      {group.length?group.map(e=>{
       const t=byId.get(opposite(e,id))!
       return <button key={edgeId(e)} className={'node '+(highlight===edgeId(e)?'lit':'')} onMouseEnter={()=>mark(edgeId(e))} onMouseLeave={()=>mark('')} onFocus={()=>mark(edgeId(e))} onBlur={()=>mark('')} onClick={()=>step(t.id)} title={t.title}>
          <span>{citation(t)}</span><b>{name(t)}</b>
          <small><FileText/>{t.hasPdf?'PDF':'题录'}{e.page?' · 引用页 '+e.page:''}</small><ChevronRight className="nodeArrow"/>
       </button>
      }):<button className="node vacant" onClick={()=>{form();define(out?'cite':'cited')}}><Plus/>{out?'添加参考文献':'添加后续引用'}</button>}
    </div>
   </div>
 }
 function connector(edges:Edge[],out:boolean){
   const start=currentOffset(edges,out?0:1)
   const group=edges.slice(start,start+capacity)
   const w=Math.max(1,group.length)*214
   return <svg className={'edges '+(out?'before':'after')} height="60" width={w} viewBox={'0 0 '+w+' 60'} preserveAspectRatio="none" aria-hidden="true">
     <defs><marker id={'arrow'+Number(out)} markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 L2 5Z" fill="var(--direction)"/></marker></defs>
     {group.map((e,i)=>{
       const d=i-(group.length-1)/2,x=w/2+214*d,y=w/2+d*Math.min(84,275/Math.max(1,group.length-1)),a=out?y:x,b=out?x:y
       return <g key={edgeId(e)} className={highlight===edgeId(e)?'lit':''}>
         <path d={'M'+a+' 57 C'+a+' 25 '+b+' 37 '+b+' 3'} pathLength="1" markerEnd={'url(#arrow'+Number(out)+')'}/>
         <circle cx={a} cy="56" r="3.2"/>
       </g>
     })}
   </svg>
 }
 function source(p:Paper){
  const url=sourceLink(p,catalog)
  return <div className="buttonRow">
    <button className="secondary" onClick={()=>open(p)}><BookOpen/>{p.hasPdf?'打开论文':'查看题录'}</button>
    {url&&<Button label="查看论文来源" onClick={()=>call('link',{url})}><ExternalLink/></Button>}
  </div>
 }
 function evidence(e:Edge){
  const other=byId.get(opposite(e,id))!
  const from=byId.get(e.from)!,to=byId.get(e.to)!
  return <div className={'evidence '+(e.kind==='compare'?'paired':e.from===id?'before':'after')+(highlight===edgeId(e)?' lit':'')} key={edgeId(e)} onMouseEnter={()=>highlightEvidence(e)} onMouseLeave={()=>mark('')} onFocus={()=>highlightEvidence(e)} onBlur={()=>mark('')}>
    <div className="proofTitle"><b title={from.title}>{name(from)}</b>{e.kind==='cite'?<ArrowRight/>:<ArrowLeftRight/>}<b title={to.title}>{name(to)}</b><div className="space"/><Button label="解除关联" onClick={()=>{warn('');ask(e)}}><X/></Button></div>
    <p>{e.basis}</p>{e.quote&&<blockquote>{e.quote}</blockquote>}
    {e.indexedQuote&&<details className="indexFragment"><summary>此处补齐了单词间距，查看索引原文</summary><blockquote>{e.indexedQuote}</blockquote></details>}
    <div className="proofActions"><small>{readOrigin(e)}</small>
    {!!e.page&&from.hasPdf&&<button className="pageProof" title={'返回 '+name(from)+' 的 PDF 核对'} onClick={()=>desk.open(from,e.page,undefined,undefined,{highlight:e.indexedQuote||e.quote})}>第 {e.page} 页<ArrowUpRight/></button>}
    {canRead(from,to)&&<button className="pageProof" onClick={()=>desk.show({view:'compare',left:from.id,right:to.id,leftPage:e.page})}><Columns2/>对读</button>}
    <div className="space"/><button className="link" onClick={()=>step(other.id)}>转到此文<ChevronRight/></button></div>
    {e.kind==='cite'&&from.hasPdf&&<ReferenceCheck key={edgeId(e)+'-'+e.page} edge={e} source={from} target={to}/>}
  </div>
 }
 function editCriterion(t:Paper){
   const before=criteria[t.id]||{}
   const initial=Object.fromEntries(dimensions.map((name,i)=>[name,before[name]??(i===1?t.abstract:'')]))
   baseline.current={before:{...before},initial}
   resolve([]);warn('');edit(t)
 }
 function resolveOne(c:FieldConflict,mine:boolean){
   const box=editor.current?.elements.namedItem(c.name)
   if(!(box instanceof HTMLTextAreaElement))return
   if(!mine)box.value=c.live
   const {before,initial}=baseline.current
   before[c.name]=initial[c.name]=c.live
   if(conflicts.length===1)warn('')
   resolve(prior=>prior.filter(f=>f.name!==c.name))
 }
 function field(t:Paper,k:string,i:number){
   const note=criteria[t.id]?.[k]
   const text=note??(i===2?t.abstract:'')
   const jump=firstPage(note??'',t)
   if(!text)return <button className="criterion blank" onClick={()=>editCriterion(t)}><Plus/>补充记录</button>
   return <div className="matrixField">
    {jump?<p className="withPage">{text.slice(0,jump.index)}<button className="matrixPage" title={'打开 '+name(t)+' 的 PDF 第 '+jump.page+' 页'} onClick={()=>open(t,jump.page)}>{jump.label}<ArrowUpRight/></button>{text.slice(jump.index+jump.label.length)}</p>:
     <button className="criterion" onClick={()=>editCriterion(t)} title="编辑比较笔记">{text}</button>}
    {jump&&<Button cls="criterion editField" label={'编辑 '+name(t)+' 的'+k} onClick={()=>editCriterion(t)}><NotebookPen/></Button>}
   </div>
 }
 if(!p)return <div className="empty"><Network/>先导入论文，再建立引用与对照关系。</div>
 if(!ready)return <div className="empty">{error||<><Loader2 className="spin"/>读取本地关系</>}</div>
 return <div className="relations">
  <div className="relationTop"><h1>文献关系</h1>
    {options.length>1&&<Menu label="筛选关系图范围" cls="graphScope" align="left"
       trigger={<><Layers2/><span>{current.title}</span><em>{papers.length}</em><ChevronDown/></>}>
      {()=>options.map(item=><button key={item.id} className="graphFilter" disabled={item.id===current.id} onClick={()=>scopeGraph(item.id)}>
       <span>{item.title}</span><small>{item.count}</small>{item.id===current.id&&<Check/>}
      </button>)}
    </Menu>}
    <div className="space"/><button className="secondary" onClick={discoverLinks}><Compass/>发现引用</button><button className="primary" onClick={form}><Link2/>添加关系</button>
  </div>
  <div className="relationNav">
   <Button label="返回上一节点" disabled={!history.length} onClick={()=>{step(history.at(-1)!,false);trace(history.slice(0,-1))}}><ArrowLeft/></Button>
   <button className="pickFocus" onClick={()=>{search('');toggle(true)}} title="选择中心论文"><span>{name(p)}</span><ChevronDown/></button>
   <div className="space"/>
   <div className="seg" role="group" aria-label="关系视图">
    <button className={mode==='cite'?'selected':''} aria-pressed={mode==='cite'} onClick={()=>change('cite')}><GitFork/>纵向引用</button>
    <button className={mode==='compare'?'selected':''} aria-pressed={mode==='compare'} onClick={()=>change('compare')}><Table2/>横向对照</button>
    <button className={mode==='path'?'selected':''} aria-pressed={mode==='path'} onClick={()=>change('path')}><Route/>找路径</button>
    <button className={mode==='network'?'selected':''} aria-pressed={mode==='network'} onClick={()=>change('network')}><Network/>{current.id==='*'?'全库图谱':current.id==='&'?'共读图谱':'项目图谱'}</button>
   </div>
  </div>
  {mode==='path'?<PathView key={current.id+':'+p.id} papers={papers} source={p} scope={current.id} groups={groups} version={links} focus={v=>{step(v);change('cite')}}/>:mode==='network'?<NetworkMap key={current.id} scope={current.id==='*'?'全库图谱':current.title+'图谱'} papers={papers} edges={links} current={p} select={step}
    connect={()=>change('path')} follow={()=>change('cite')} read={()=>open(p)}/>:mode==='cite'?<div className="flowView">
    <div className="graphCanvas" ref={cards}>
     <div key={id} className="diagram">
      {lane(cited,true)}{connector(cited,true)}
      <button className="central" onClick={()=>open(p)} title={p.title}>
        <small><BookOpen/>当前论文<i/>{citation(p)}</small>
        <b>{name(p)}</b><span>{name(p)===p.title?p.authors:p.title}</span>
        <svg className="flowInsignia" viewBox="0 0 136 156" aria-hidden="true">
          {Array.from({length:11},(_,i)=><ellipse key={i} cx="114" cy="77" rx={85-i*4} ry={98-i*4} transform={'rotate('+(-43+i*6)+' 114 77)'}/>)}
          <path d="M94 29Q94 44 109 44Q94 44 94 59Q94 44 79 44Q94 44 94 29Z"/>
        </svg>
      </button>
      {connector(citing,false)}{lane(citing,false)}
     </div>
     <div className="legend"><ArrowUp/>箭头指向被引文献<i/>点击节点追踪引用</div>
    </div>
    <div className="rightRail" key={id}>
     <h3><ScanSearch/>引用依据 <small>{refs.length}</small></h3>
     <p className="hint">点击页码可回到引用方的 PDF 核对原文。</p>
     {refs.map(evidence)}
     {!refs.length&&<button className="secondary" onClick={discoverLinks}><Compass/>从本地全文发现候选</button>}
     <h3><ArrowLeftRight/>横向对照 <small>{comp.length}</small></h3>
     {comp.map(evidence)}
     {!comp.length&&<button className="secondary" onClick={()=>{form();define('compare')}}><Plus/>添加横向对照</button>}
     {catalogEntry&&<><h3><ListChecks/>收录依据</h3><p className="hint">{catalogEntry.provenance}</p>{source(p)}</>}
    </div>
  </div>:<div className="compareView">
   <div className="compareList">
    <span className="compareCount">对照组 <b>{selected.length} / 4</b></span>
    {selected.slice(1).map(t=><button className="compareTag" key={t.id} title={'移出对照组 · '+t.title} onClick={()=>select(partners.filter(k=>k!==t.id))}><span>{name(t)}</span><X/></button>)}
    <div className="space"/>
    {selected.length===2&&canRead(p,selected[1])&&<button className="askCompare" onClick={()=>desk.show({view:'compare',left:p.id,right:selected[1].id})}><Columns2/>并排读</button>}
    {assignment&&<button className="askCompare" title={'交给 Codex 比较 · '+assignment.title} onClick={compareTask}><SquareTerminal/>请 Codex 比较</button>}
    <button className="choosePeers" onClick={()=>{pair(partners);search('')}}><Plus/>选择论文</button>
   </div>
   <div className="matrix"><table style={{minWidth:128+selected.length*214}}><thead><tr><th scope="col"><Table2/>比较维度</th>{selected.map((t,i)=><th scope="col" key={t.id} className={'articleHeader column'+i}>
      <div><b title={t.title}>{name(t)}</b>{!i&&<span>参照</span>}<Button label={'编辑 '+name(t)+' 的比较笔记'} cls="editColumn" onClick={()=>editCriterion(t)}><NotebookPen/></Button></div>
      <small title={citation(t)}>{citation(t)}</small>
    </th>)}</tr></thead>
    <tbody>{['论文',...dimensions,'精读定位','对照理由','来源'].map((k,i)=>{
      const RowIcon=rowIcons[i]
      return <tr key={k}><th scope="row"><RowIcon/>{k}</th>{selected.map((t,n)=>{
       const guide=catalog[t.id]
       const relation=comp.find(e=>opposite(e,id)===t.id)
       return <td key={t.id} className={'column'+n}>{i===0?<div className="matrixReference"><span>{t.title}</span>{source(t)}</div>:i===6?guide?.jumps?.length&&t.hasPdf?guide.jumps.map(j=><button className="jumpRow" key={j.page+j.comment} onClick={()=>open(t,j.page)}><b>P{j.page}</b>{j.comment}</button>):'暂无定位':i===7?(t.id===id?'当前参照论文':relation?.basis||'临时选择，尚无关联说明'):i===8?<>{guide?.provenance||'本地导入'}<button className="link" onClick={()=>editCriterion(t)}>编辑比较笔记</button></>:field(t,k,i)}</td>
      })}</tr>
    })}</tbody></table>
   </div>
  </div>}
  {draft&&<Modal title="选择对照论文" close={()=>{pair(null);search('')}}>
    <div className="dialogBody">
      <p className="hint">以 {name(p)} 为参照，已选 {draft.length} / 3。{draft.length===3?'如需更换，请先移出一篇。':'最多再选三篇。'}</p>
      {!!draft.length&&<div className="compareList draftSelection">{draft.map(k=>{
        const t=byId.get(k)
        return t&&<button className="compareTag" key={k} title={'移出对照组 · '+t.title} onClick={()=>pair(draft.filter(i=>i!==k))}><span>{name(t)}</span><X/></button>
      })}</div>}
      <div className="search"><Search/><input autoFocus placeholder="查找文献标题、作者或标签" value={q} onChange={e=>search(e.target.value)}/></div>
      <div className="selectPapers">{results.filter(t=>t.id!==id).sort((a,b)=>Number(recommended.has(b.id))-Number(recommended.has(a.id))).slice(0,120).map(t=>{
         const chosen=draft.includes(t.id)
         return <button key={t.id} aria-pressed={chosen} disabled={!chosen&&draft.length>=3} className={chosen?'on':''} onClick={()=>{
           pair(chosen?draft.filter(i=>i!==t.id):[...draft,t.id])
         }}><span><b>{name(t)} {recommended.has(t.id)&&<em>已有对照</em>}</b><small>{t.title}</small></span>{chosen?<Check/>:<Plus/>}</button>
      })}{!results.some(t=>t.id!==id)&&<p className="hint">没有其他匹配的论文</p>}</div>
    </div>
    <div className="actions"><button className="secondary" onClick={()=>{pair(null);search('')}}>取消</button><button className="primary" onClick={()=>{select(draft);pair(null);search('')}}>更新对照组</button></div>
  </Modal>}
  {choose&&<Modal title="选择中心论文" close={()=>toggle(false)}><div className="dialogBody">{list(false)}</div></Modal>}
  {add&&<Modal title="添加文献关系" close={()=>{if(!saving.length)creating(false)}} wide>
    <div className="dialogBody">
     <div className="field"><b>{name(p)}</b><Select label="关系类型" value={kind} options={{cite:'引用了 ↓',cited:'被下方论文引用',compare:'和下方论文横向对照'}} onChange={define}/></div>
     {list(true)}
     <label className="field">关系依据<textarea value={basis} rows={2} onChange={e=>write(e.target.value)} placeholder="记录引用上下文或可比的方法、实验和局限"/></label>
     {kind!=='compare'&&<label className="field">引用方的 PDF 页码（选填）<input type="number" min="1" value={page} onChange={e=>locate(e.target.value)}/></label>}
     {error&&<div className="error">{error}</div>}
    </div><div className="actions"><button className="secondary" disabled={!!saving.length} onClick={()=>creating(false)}>取消</button><button className="primary" disabled={!!saving.length||!other||!basis.trim()} onClick={()=>{
      const from=kind==='cited'?other:id,to=kind==='cited'?id:other
      if(kind!=='compare'&&page&&(!Number.isInteger(+page)||+page<1||+page>(byId.get(from)?.pages||Infinity))){warn('请填写引用方有效的 PDF 页码。');return}
      void save({from,to,kind:kind==='compare'?'compare':'cite',origin:'manual',basis:basis.trim(),page:kind!=='compare'&&page?Number(page):undefined})
     }}>保存关系</button></div></Modal>}
  {discover&&<Modal title="发现引用" close={()=>{if(!saving.length)browse(false)}} wide><div className="dialogBody">
    <p className="hint">仅在本地正文的参考文献部分匹配完整题名。分栏、跨页或扫描件可能漏检。请核对候选原文后再确认。</p>
    {pending?<Loader2 className="spin"/>:!candidates.length?<p>当前没有待确认的新匹配。</p>:candidates.map(e=><div className="candidate" key={edgeId(e)}><b>{name(byId.get(e.from)!)} → {name(byId.get(e.to)!)}</b>
      <button className="link" disabled={!!saving.length} onClick={()=>{browse(false);open(byId.get(e.from)!,e.page)}}>查看第 {e.page} 页</button>
      <button className="secondary" disabled={saving.includes(edgeId(e))} onClick={()=>save({...e,origin:'manual',basis:'本地文献题名匹配，经手动确认。'})}>{saving.includes(edgeId(e))?'保存中…':'确认关系'}</button></div>)}
     {error&&<p className="error">{error}</p>}
  </div></Modal>}
  {remove&&<Modal title="解除这条关系？" close={()=>{if(!saving.length)ask(null)}}><p className="dialogBody">只移除连线，保留论文、批注和比较笔记。</p>{error&&<p className="error">{error}</p>}<div className="actions"><button className="secondary" disabled={!!saving.length} onClick={()=>ask(null)}>取消</button><button className="primary remove" disabled={!!saving.length} onClick={async()=>{if(await persist(remove,true))ask(null)}}>解除关联</button></div></Modal>}
  {editing&&<Modal title={'比较笔记 · '+name(editing)} close={()=>{if(!editingBusy){edit(null);warn('')}}} wide><form ref={editor} onSubmit={async e=>{
    e.preventDefault()
    if(editingBusy||conflicts.length)return
    const values=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>
    setEditingBusy(true);warn('')
    try{
      const next=await revise<Criteria>('graph.criteria',{},current=>{
        const {before,initial}=baseline.current
        const {fields,conflicts}=mergeFields(before,initial,current[editing.id]||{},values)
        if(conflicts.length){
          resolve(conflicts)
          throw Error('同一栏有新内容。请先核对下方差异，未保存的文字仍在编辑框里。')
        }
        return {...current,[editing.id]:fields}
      })
      sequence.current++;changeCriteria(next);edit(null)
    }catch(err){warn(explain(err))}finally{setEditingBusy(false)}
  }}><div className="dialogBody">
    {!!conflicts.length&&<p className="error">{error}</p>}
    {dimensions.map(k=>{
     const change=conflicts.find(t=>t.name===k)
     return <div key={k} className="graphMemo">
       <label className="field">{k}<textarea readOnly={editingBusy} name={k} rows={3} defaultValue={baseline.current.initial[k]}/></label>
       {change&&<aside>
         <b>刚刚同步的版本</b>
         <p>{change.live||'这项内容已清空。'}</p>
         <button className="secondary" type="button" onClick={()=>resolveOne(change,false)}>使用同步内容</button>
         <button className="secondary" type="button" onClick={()=>resolveOne(change,true)}>保留编辑框内容</button>
       </aside>}
     </div>
    })}
    {!conflicts.length&&error&&<p className="error">{error}</p>}
   </div>
   <div className="actions"><button className="primary" disabled={editingBusy||!!conflicts.length}>保存比较笔记</button></div></form></Modal>}
 </div>
}
