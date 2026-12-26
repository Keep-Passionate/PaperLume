import {useContext,useEffect,useRef,useState} from 'react'
import {ArrowRight,BookOpen,Check,CircleCheck,ClipboardCopy,Copy,CornerDownLeft,Feather,FileText,Filter,FolderInput,Github,Layers,Library,Loader2,MessagesSquare,Network,Plus,Search,SquareTerminal,Star,StickyNote,WifiOff} from 'lucide-react'
import type {Paper} from '../types'
import {call,copy,explain,notify,type Info} from '../bridge'
import {Reading,short} from '../catalog'
import {Button} from '../ui'
import {useDesk,lab,labels,type Panel,type RecordItem} from './types'
import {Blank,Busy,Finder,Sheet} from './Sheet'
import {ImportManuscript} from '../tex/ImportManuscript'
import {ProjectForm,Projects,Membership,Papers,Drafts,NewDraft} from './Projects'
import {Capture,RecordList,RecordView,ToDraft,commandFor} from './Records'
import {Arrivals} from './Arrivals'
import {Handoff} from './Handoff'
import {RepositoryConnect,RepoBrowser} from './Repository'
import {Plan,Trails,TrailView} from './Trails'
import {ProjectResources,ResourcePanel} from './ResourcePanel'
import './panels.css'

type Row={label:string;meta:string;icon:typeof Search;action:()=>void}
function SearchPanel({papers}:{papers:Paper[]}){
 const {active,overview,show,write,open,navigate,projects,activate}=useDesk()
 const {catalog}=useContext(Reading)
 const [value,find]=useState(''),[index,point]=useState(0),[records,results]=useState<RecordItem[]>([])
 const term=value.trim().toLowerCase(),rows:Row[]=[]
 const box=useRef<HTMLDivElement>(null)
 useEffect(()=>{
   if(!active||!term)return
   let live=true
   void lab<RecordItem[]>('records',{project:active.id,query:term.slice(0,250),limit:10}).then(r=>{if(live)results(r)})
   return ()=>{live=false}
 },[term,active?.id])
 const places:Row[]=[
   {label:'打开论文库',meta:'全部论文',icon:Library,action:()=>navigate('all')},
   {label:'文献关系',meta:'纵向引用与横向对照',icon:Network,action:()=>navigate('relations')},
   {label:'写作台',meta:'Ctrl J',icon:Feather,action:()=>write(overview?.drafts[0]?.id)},
   {label:'新建科研项目',meta:'项目',icon:Plus,action:()=>show({view:'project',create:true})},
   {label:'Codex 联动',meta:'本机 MCP',icon:SquareTerminal,action:()=>show({view:'codex'})},
 ]
 if(active)places.unshift(
   {label:'继续研究',meta:'Codex · 当前项目交接',icon:ArrowRight,action:()=>show({view:'handoff'})},
   {label:'交给 Codex',meta:'新增研究任务',icon:MessagesSquare,action:()=>show({view:'capture',seed:{kind:'question'}})},
   {label:'Codex 回传',meta:overview?.unseen?'有新回传':'查看本项目联动记录',icon:MessagesSquare,action:()=>show({view:'arrivals'})},
   {label:'保存素材',meta:active.title,icon:StickyNote,action:()=>show({view:'capture'})},
   {label:'GitHub 资料',meta:active.repo||'连接仓库',icon:Github,action:()=>show({view:'git'})}
 )
 if(!term)rows.push(...places)
 for(const p of projects)if(p.id!==active?.id&&[p.title,p.id].join(' ').toLowerCase().includes(term))
   rows.push({label:p.title,meta:'切换项目',icon:Layers,action:()=>{void activate(p.id);show()}})
 if(term){
   const membership=new Set(overview?.papers||[])
   const local=papers.filter(p=>!p.deletedAt&&[p.title,p.venue,p.authors,p.doi,p.arxiv,...p.tags,short(p,catalog),p.abstract].join(' ').toLowerCase().includes(term))
   local.sort((a,b)=>Number(membership.has(b.id))-Number(membership.has(a.id)))
   for(const d of overview?.drafts||[])if(d.title.toLowerCase().includes(term))
    rows.push({label:d.title||'未命名稿件',meta:'第 '+d.revision+' 版',icon:FileText,action:()=>write(d.id)})
   for(const r of records)rows.push({label:r.title,meta:labels[r.kind],icon:StickyNote,action:()=>show({view:'record',id:r.id})})
   for(const p of local.slice(0,40))rows.push({label:(catalog[p.id]?.code?catalog[p.id].code+' · ':'')+p.title,meta:p.hasPdf?p.pages+' 页':'题录',icon:BookOpen,action:()=>open(p)})
   rows.push(...places.filter(r=>(r.label+' '+r.meta).toLowerCase().includes(term)))
 }
 const current=Math.min(rows.length-1,index)
 useEffect(()=>{box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[current])
 return <Sheet title="快速前往" center>
   <Finder value={value} label="搜索论文、稿件、素材和操作" onChange={s=>{find(s);point(0);results([])}}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing||!rows.length)return
      if(e.key==='Enter'){e.preventDefault();rows[current]?.action()}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();point((current+rows.length+(e.key==='ArrowDown'?1:-1))%rows.length)}
    }}/>
   <div ref={box} className="labRows commandRows" role="listbox">
    {rows.map(({label,meta,icon:I,action},i)=><button role="option" aria-selected={current===i} onClick={action} key={i} className="labRow">
      <I/><span><b>{label}</b></span><small>{meta}</small>{current===i&&<CornerDownLeft/>}</button>)}
    {!rows.length&&<Blank>没有找到。正文检索请到论文库按 Ctrl K。</Blank>}
   </div>
   <small className="labKeys">↑ ↓ 选择　　 Enter 打开　　 Esc 关闭</small>
 </Sheet>
}

type Status={last:string;listening:boolean;installed:boolean;adapter:string;inbox:string}
function Connector(){
 const {active,show}=useDesk()
 const [status,update]=useState<Status>()
 const read=()=>void call<Status>('connectorStatus').then(update)
 useEffect(read,[])
 const demos=[
   '请从研光读取「'+active?.title+'」的未完成问题，结合对应章节核对后，把回复写回原记录。',
   '帮我找与「'+active?.title+'」直接相关的顶会论文。核对题录和原文，将中文导读、精读页码和局限一起存进研光。',
   '把我们决定保留的段落同步到研光「'+active?.title+'」的协作稿。手工稿请先发带原文的修改建议。',
 ]
 return <Sheet title="Codex 联动" foot={<><button className="secondary" onClick={read}>刷新状态</button><div className="space"/>
   {active&&<button className="primary" onClick={()=>show({view:'capture',seed:{kind:'question'}})}><Plus/>新建任务</button>}</>}>
   {!status?<Busy/>:<>
    <section className="labRepo">
      <strong>{status.listening?<CircleCheck/>:<WifiOff/>}{status.listening?'本机通道已就绪':'本机通道尚未就绪'}</strong>
      <p>连接器{status.installed?'已安装':'未随当前版本安装'}。{status.last?'最近一次 MCP 握手 '+new Date(status.last).toLocaleString('zh-CN',{hour12:false})+'。':'尚未收到 MCP 客户端握手。'}</p>
    </section>
    <p className="labHint">研光只响应当前任务发起的请求。保存到本机的待办会等你指定对话处理。未打开研光时，Codex 也可将资料写入本地库。</p>
    {active&&<>
      <h3>在 Codex 对话中使用</h3>
      <div className="labDemos">{demos.map((s,i)=><button key={s} onClick={()=>copy(i?s:commandFor(active.id))}><span>{s}</span><Copy/></button>)}</div>
      <button className="secondary" onClick={()=>copy('paperlume://project/'+active.id)}>复制项目链接 · {active.id}</button>
    </>}
    <h3>本机权限</h3>
    <p className="labHint">MCP 可按项目读取论文页、批注、共享素材与稿件正文。仅研光可见的素材、密钥和私库文件不通过此接口返回。稿件改动会校验版本。Zotero 不接受此接口的写入。</p>
    <p className="labHint">需要挂接开放获取的全文时，让 Codex 把已核对的 PDF 暂存在收件目录，再用文件名导入。不需要定时扫描。</p>
    <button className="labCopyPath" onClick={()=>copy(status.inbox)}><code>{status.inbox}</code><Copy/></button>
    {status.installed&&<details className="labDetails"><summary>连接其他 Codex 环境</summary>
     <p>在相同电脑上使用 Node.js ≥ 22。将下方命令复制到终端，注册后新开会话。</p>
     <button className="labCopyPath" onClick={()=>copy('codex mcp add paperlume -- node "'+status.adapter+'" --mcp')}><code>codex mcp add paperlume -- node "{status.adapter}" --mcp</code><Copy/></button>
    </details>}
   </>}
 </Sheet>
}
export type PanelProps={panel:Panel;papers:Paper[];info:Info}
export default function Panels({panel,papers}:PanelProps){
 const {active}=useDesk()
 switch(panel.view){
   case 'importTex':return <ImportManuscript source={panel.source}/>
   case 'project':return <ProjectForm create={panel.create}/>
   case 'projects':return <Projects/>
   case 'search':return <SearchPanel papers={papers}/>
   case 'resources':return <ResourcePanel key={panel.paper+(panel.id||'')+String(!!panel.create)} paper={papers.find(p=>p.id===panel.paper)} focus={panel.id} create={panel.create}/>
   case 'membership':return <Membership papers={panel.papers}/>
   case 'codex':return <Connector/>
 }
 if(!active)return <ProjectForm create/>
 switch(panel.view){
   case 'supplements':return <ProjectResources key={active.id}/>
   case 'handoff':return <Handoff key={active.id}/>
   case 'arrivals':return <Arrivals key={active.id}/>
   case 'trails':return <Trails key={String(panel.archived)} archived={panel.archived}/>
   case 'trail':return <TrailView key={panel.id} id={panel.id} papers={papers}/>
   case 'plan':return <Plan from={panel.from} first={panel.first}/>
   case 'capture':return <Capture papers={papers} seed={panel.seed} edit={panel.edit}/>
   case 'papers':return <Papers papers={papers}/>
   case 'drafts':return <Drafts/>
   case 'newDraft':return <NewDraft/>
   case 'git':return active.head?<RepoBrowser/>:<RepositoryConnect/>
   case 'connect':return <RepositoryConnect/>
   case 'records':return <RecordList key={panel.scope?.paper||panel.scope?.draft||'all'} filter={panel.filter} scope={panel.scope}/>
   case 'toDraft':return <ToDraft {...panel}/>
   case 'record':return <RecordView key={panel.id} restore={panel} id={panel.id} scope={panel.scope} papers={papers}/>
   default:return <Projects/>
 }
}
