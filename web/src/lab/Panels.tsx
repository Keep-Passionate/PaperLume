import {SearchPanel} from './Spotlight'
import {screen} from '../screens'
import {useEffect,useState} from 'react'
import {CircleCheck,Copy,Plus,WifiOff} from 'lucide-react'
import type {Paper} from '../types'
import {call,copy,type Info,type Preferences} from '../bridge'
import {useDesk,type Panel} from './types'
import {Busy,Sheet} from './Sheet'
import {ImportManuscript} from '../tex/ImportManuscript'
import {ProjectForm,Projects,Membership,Papers,Drafts,NewDraft} from './Projects'
import {Capture,RecordList,RecordView,ToDraft,commandFor} from './Records'
import {Arrivals} from './Arrivals'
import {ProjectBrief} from './ProjectBrief'
import {Handoff} from './Handoff'
import {RepositoryConnect,RepoBrowser} from './Repository'
import {Plan,Trails,TrailView} from './Trails'
import {ProjectResources,ResourcePanel} from './ResourcePanel'
import './panels.css'

const Parallel=screen(()=>import('./Parallel'),<Sheet title="论文对读"><Busy/></Sheet>).View
const Sources=screen(()=>import('./Passages'),<Sheet title="稿件依据"><Busy/></Sheet>).View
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
export type PanelProps={panel:Panel;papers:Paper[];info:Info;prefs:Preferences}
export default function Panels({panel,papers,prefs}:PanelProps){
 const {active}=useDesk()
 switch(panel.view){
   case 'brief':{
     const paper=papers.find(t=>t.id===panel.paper)
     return <Sheet title="阅读问题" back={{view:'search',term:panel.term}}>
       {paper?<><h3>{paper.title}</h3><ProjectBrief paper={paper}/></>:<p>这篇论文已不在当前书库。</p>}
     </Sheet>
   }
   case 'importTex':return <ImportManuscript source={panel.source}/>
   case 'project':return <ProjectForm create={panel.create}/>
   case 'projects':return <Projects/>
   case 'search':return <SearchPanel papers={papers} initial={panel.term}/>
   case 'resources':return <ResourcePanel key={panel.paper+(panel.id||'')+String(!!panel.create)} paper={papers.find(p=>p.id===panel.paper)} focus={panel.id} create={panel.create}/>
   case 'membership':return <Membership papers={panel.papers}/>
   case 'codex':return <Connector/>
 }
 if(!active)return <ProjectForm create/>
 switch(panel.view){
   case 'sources':return <Sources key={active.id+panel.draft} initial={panel}/>
   case 'compare':return <Parallel key={active.id} initial={panel} prefs={prefs}/>
   case 'supplements':return <ProjectResources key={active.id}/>
   case 'handoff':return <Handoff key={active.id}/>
   case 'arrivals':return <Arrivals key={active.id}/>
   case 'trails':return <Trails key={String(panel.archived)} archived={panel.archived}/>
   case 'trail':return <TrailView key={panel.id} id={panel.id} papers={papers}/>
   case 'plan':return <Plan from={panel.from} first={panel.first} seed={panel.seed}/>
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
