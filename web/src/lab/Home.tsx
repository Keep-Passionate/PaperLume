import {useContext,useEffect,useMemo,useRef,useState} from 'react'
import {Columns2,Paperclip,Route as RouteIcon,ArrowDownRight,ArrowRight,ArrowUpRight,BookOpen,BookOpenText,Check,ChevronRight,ChevronDown,ChevronLeft,Circle,Command,Copy,Ellipsis,Feather,FileText,FolderGit2,FolderPlus,GitBranch,Github,Highlighter,Inbox,Layers,LibraryBig,MessagesSquare,Network,NotebookPen,PanelRightOpen,PenLine,Plus,PlusCircle,Search,Settings2,SquareTerminal,StickyNote,Waypoints} from 'lucide-react'
import {Button,Menu,WindowControls} from '../ui'
import {copy,type Info,type Preferences} from '../bridge'
import {Reading,short,citation} from '../catalog'
import {Cover} from '../Shelf'
import {startResources} from './resourcePage'
import {prepareTex,prepareReader,graphScreen,deskScreen,panelScreen} from '../screens'
import type {Paper} from '../types'
import {useDesk,labels,age,type RecordItem} from './types'
import {continueReading,readingOrder} from './readingOrder'
import {usePageIntent} from './usePageIntent'
import {Atlas,type GuideFocus} from './Atlas'
import './home.css'

type Props={prefs:Preferences;light:boolean;info:Info;hidden:boolean;inspect:(p:Paper,scope:Paper[])=>void;graph:(p:Paper)=>void;importPdf:()=>void}
export function LabMark(){
 return <svg className="labMark" viewBox="0 0 36 36" fill="none" aria-hidden="true">
   <path d="M18 0C17.2 7.8 14.6 10.6 7 11.8C14.6 13 17.2 15.8 18 24C18.8 15.8 21.4 13 29 11.8C21.4 10.6 18.8 7.8 18 0Z" fill="currentColor"/>
   <path d="M3 13C3 25 14 20 18 32C22 20 33 25 33 13M2 19C2 30 12 25 18 34C24 25 34 30 34 19" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>
}
const digits=(n:number)=>String(n).padStart(2,'0')
function IconItem({item:r}:{item:RecordItem}){
 const I=({task:Circle,note:StickyNote,evidence:BookOpenText,decision:Check,answer:MessagesSquare,proposal:PenLine,quote:Highlighter,question:MessagesSquare})[r.kind]
 return <I/>
}
function HandOff(){
 const {overview,show,active}=useDesk()
 const [tab,pick]=useState<'all'|'open'>('all')
 const items=tab==='open'?overview?.pending:overview?.records
 return <section className="labHandoff">
   <div className="labHeading">
     <button className="labTitle" onClick={()=>show({view:'records'})}>Codex 协作<ArrowUpRight/></button>
     <div className="space"/>
     <div className="labSwitch">
       <button aria-pressed={tab==='all'} onClick={()=>pick('all')}>最近</button>
       <button aria-pressed={tab==='open'} onClick={()=>pick('open')}>待办 {active?.tasks||''}</button>
       <button className="inboxJump" title={overview?.unseen?'有新回传':'查看 Codex 回传'} onPointerEnter={panelScreen.prepare}
         onClick={()=>show({view:'arrivals'})}>回传{overview?.unseen&&<i/>}</button>
     </div>
   </div>
   <div className="labComposeBox">
     <button className="labCompose" onClick={()=>show({view:'capture',seed:{kind:'question'}})}>
       <SquareTerminal/>交给 Codex 研究…<span className="space"/><i><ArrowUpRight/></i>
     </button>
     <button className="resumeJump" title="按阅读、写作或待办范围预览项目交接" onPointerEnter={panelScreen.prepare}
       onClick={()=>show({view:'handoff'})}><Waypoints/>继续研究</button>
   </div>
   {items?.slice(0,3).map(r=>
     <button key={r.id} className="labNote" data-kind={r.kind} onClick={()=>show({view:'record',id:r.id})}>
        <span className="labGlyph"><IconItem item={r}/></span>
        <span><b>{r.title}</b><small>{labels[r.kind]}<i/> {r.author==='codex'?'Codex':'我'}<i/> {age(r.updated)}</small></span>
        <ChevronRight/>
     </button>
   )}
   {items&&!items.length&&<button className="labStart" onClick={()=>show({view:'capture',seed:{kind:tab==='open'?'task':'note'}})}>
      <Plus/>{tab==='open'?'添加第一条待办':'记下研究素材'}</button>}
 </section>
}
export default function ResearchHome({prefs,light,info,hidden,inspect:preview,graph,importPdf}:Props){
 const {active,projects,activate,overview,projectPapers:papers,navigate,open,show,write,settings,revision}=useDesk()
 function prepareFiles(){panelScreen.prepare();if(active)void startResources(active.id,revision,papers)}
 const {catalog}=useContext(Reading)
 const [choice,select]=useState(0)
 const [readingTab,filter]=useState<'focus'|'recent'|'new'>('focus')
 const idx=projects.findIndex(p=>p.id===active?.id)
 const [first,start]=useState(0)
 const subset=projects.slice(first,first+4)
 useEffect(()=>{
  select(0);filter('focus')
  start(Math.max(0,Math.floor(idx/4)*4))
 },[active?.id,idx])
 useEffect(()=>{
   const idle=requestIdleCallback(panelScreen.prepare,{timeout:1600})
   return ()=>cancelIdleCallback(idle)
 },[])
 const recent=useMemo(()=>papers.filter(p=>p.openedAt&&p.hasPdf).sort((a,b)=>b.openedAt.localeCompare(a.openedAt)),[papers])
 const fresh=useMemo(()=>[...papers].sort((a,b)=>b.addedAt.localeCompare(a.addedAt)),[papers])
 const guide=useMemo(()=>readingOrder(papers),[papers])
 const files=useMemo(()=>papers.reduce((n,p)=>n+(p.resourceCount??0),0),[papers])
 const queue=readingTab==='focus'?guide:readingTab==='recent'?recent:fresh
 const inspect=(p:Paper)=>preview(p,queue.some(row=>row.id===p.id)?queue:guide)
 const pending=continueReading(papers,guide)
 const draft=overview?.drafts[0]
 const trail=overview?.trails?.[0]
 const [low,compact]=useState(()=>matchMedia('(max-height:704px)').matches)
 useEffect(()=>{
   const threshold=matchMedia('(max-height:704px)')
   const change=()=>{compact(threshold.matches);select(0)}
   threshold.addEventListener('change',change)
   return ()=>threshold.removeEventListener('change',change)
 },[])
 const pageSize=low?3:4
 const size=Math.max(1,Math.ceil(queue.length/pageSize))
 const page=Math.min(size-1,choice)
 const atlas=useRef<GuideFocus>(null)
 const anticipate=usePageIntent(prefs,hidden,active?.id)
 const chooseDraft=()=>draft?write(draft.id):show({view:'newDraft'})
 const clip=(paper:Paper)=>{
   const title=overview?.questions?.[paper.id]?.question||catalog[paper.id]?.headline
   if(title)return title
   return (catalog[paper.id]?.summary||paper.abstract||paper.title).match(/^.{1,66}?[？。！]/)?.[0]||(catalog[paper.id]?.summary||paper.abstract||paper.title).slice(0,80)
 }
 return <div className="labFrame">
   <header className="labHeader drag">
     <button className="labLogo" aria-label="切换科研项目" onClick={()=>show({view:'projects'})} title="切换科研项目">
       <LabMark/><span>研光</span><i>PaperLume</i>
     </button>
     <div className="labNav no-drag">
       <button aria-current="page" onClick={()=>document.querySelector('.labScroll')?.scrollTo({top:0})}>工作台</button>
       <button onPointerEnter={prepareReader} onClick={()=>navigate('all')}>论文库</button>
       <button onPointerEnter={graphScreen.prepare} onClick={()=>pending?graph(pending):navigate('relations')}>文献关系</button>
       <button onPointerEnter={deskScreen.prepare} onClick={()=>draft?write(draft.id):navigate('writing')}>写作台</button>
     </div>
     <div className="space"/>
     <button className="labSearch" aria-label="搜索论文、稿件和素材" onClick={()=>show({view:'search'})}><Search/><span>搜索</span><kbd>Ctrl K</kbd></button>
     <Button label="导入论文" onClick={importPdf}><Plus/></Button>
     <Button label="偏好设置" onClick={settings}><Settings2/></Button>
     <WindowControls initial={info.maximized}/>
   </header>
   <main className="labScroll"><div className="labInner">
   <div className="labProjects">
    <div className="labTabs">
      {subset.map((p,k)=><button key={p.id} aria-pressed={active?.id===p.id} onClick={()=>activate(p.id)}>
        <i>{digits(first+k+1)}</i><b>{p.title}</b></button>)}
      {projects.length>4&&<button onClick={()=>show({view:'projects'})}>更多<ChevronDown/></button>}
      <Button label="新建科研项目" onClick={()=>show({view:'project',create:true})}><Plus/></Button>
    </div>
    <div className="space"/>
    {active&&<><button className="labGit" title={active.repo||'连接 GitHub 私库'} onClick={()=>show({view:'git'})}>
     <Github/>GitHub{active.head?<><i/><code>{active.head.slice(0,7)}</code></>:<Plus/>}</button>
     <Menu label="项目选项" trigger={<Ellipsis/>}>{()=> <>
      <button onClick={()=>show({view:'project'})}><PenLine/>编辑项目</button>
      <button onClick={()=>show({view:'trails'})}><RouteIcon/>精读路线</button>
      <button onClick={()=>show({view:'papers'})}><LibraryBig/>管理项目文献</button>
      <button onClick={()=>show({view:'drafts'})}><FileText/>管理项目稿件</button>
      <button onClick={()=>show({view:'codex'})}><SquareTerminal/>Codex 联动</button>
      <button onClick={()=>copy('paperlume://project/'+active.id)}><Copy/>复制项目链接</button>
     </>}</Menu></>}
   </div>
   <Atlas anticipate={anticipate} ref={atlas} key={active?.id||"empty"} light={light} papers={guide} pick={inspect} graph={graph} hidden={hidden}>
     <div className="labLead">
      <div className="labKicker"><i/>{active?'RESEARCH  /  '+digits(idx+1):'PAPERLUME'}</div>
      <h1 title={active?.title} className={(active?.title.length||0)>16?'long':(active?.title.match(/[\u3400-\u9fff]/)?'cjk':'')}>{active?.title||'科研工作台'}</h1>
      <p>{active?.focus||(!active?'从一个问题开始，把论文、证据和手稿放在一起。':'为这个项目写下你想解决的问题。')}</p>
      <div className="labActions">
       {active?<>
        <button className="labMainBtn" onPointerEnter={e=>anticipate(e,pending)} onClick={()=>pending?open(pending):show({view:'papers'})}>
         <BookOpen/>{pending?(pending.openedAt?'继续阅读':'开始阅读'):'选择论文'}{pending&&<b>{short(pending,catalog)}</b>}<ArrowRight/>
        </button>
        <button className="labSecondBtn" onPointerEnter={deskScreen.prepare} onClick={chooseDraft}><Feather/>{draft?'接着写':'新建稿件'}</button>
        <button className="trailShortcut" aria-label="精读路线" title={trail?trail.title+' · '+trail.done+' / '+trail.total:'新建精读路线'}
         onPointerEnter={panelScreen.prepare} onClick={()=>show(trail?{view:'trail',id:trail.id}:{view:'trails'})}>
          <RouteIcon/><span>精读路线</span>{trail&&<em>{trail.done}/{trail.total}</em>}
        </button>
       </>:<>
        <button className="labMainBtn" onClick={()=>show({view:'project',create:true})}><Plus/>新建科研项目</button>
        <button className="labSecondBtn" onClick={()=>navigate('all')}>打开论文库<ArrowRight/></button>
       </>}
      </div>
     </div>
   </Atlas>
   {active?<div className="labColumns">
     <section className="labReading">
        <div className="labHeading">
         <button className="labTitle" onClick={()=>show({view:'papers'})}>项目文献<sup>{active.papers}</sup><ArrowUpRight/></button>
         <div className="space"/>
         <div className="labSwitch">
          {(['focus','new','recent'] as const).map(k=><button key={k} aria-pressed={readingTab===k} onClick={()=>{filter(k);select(0)}}>{k==='focus'?'精读':k==='new'?'新加入':'最近阅读'}</button>)}
         </div>
        </div>
        <div className="labList" key={readingTab}>
        {queue.slice(page*pageSize,page*pageSize+pageSize).map((p,i)=>
         <article className="labPaper" key={p.id} onPointerEnter={()=>atlas.current?.follow(p.id)} onFocus={()=>atlas.current?.follow(p.id,true)}>
           <button className="labPaperMain" onPointerEnter={e=>anticipate(e,p)} onClick={()=>p.hasPdf?open(p):inspect(p)} title={p.title}>
             <Cover paper={p} index={i}/>
             <span className="labAbs"><span><b>{short(p,catalog)}</b><small>{citation(p)}</small></span>
              <em>{clip(p)}</em></span>
           </button>
           <button className={'labStatus '+p.status} onClick={()=>inspect(p)} title="打开导读与精读页码">
              {p.hasPdf?(p.status==='reading'?<><span>{p.page} / {p.pages} 页</span><i style={{backgroundSize:Math.min(100,p.page/p.pages*100)+'% 100%'}}/></>:p.status==='read'?'已读':'导读'):p.resourceCount?('资料 '+p.resourceCount):'题录'}<ChevronRight/>
           </button>
           <Button label={'速览 '+short(p,catalog)} cls="labPeek" onClick={()=>inspect(p)}><PanelRightOpen/></Button>
         </article>)}
        {!queue.length&&overview&&<button className="labStart" onClick={()=>show({view:'papers'})}><LibraryBig/>{readingTab==='recent'?'暂无阅读记录，查看项目论文':'从书库挑选相关文章'}</button>}
        </div>
        <div className="labFoot">
          <button onClick={()=>show({view:'papers'})}><Plus/>管理文献</button>
          {pending&&papers.some(p=>p.hasPdf&&p.id!==pending.id)&&<button className="suppOpen dualStart" onPointerEnter={()=>{panelScreen.prepare();void import('./Parallel')}} onClick={()=>show({view:'compare',left:pending.id})} aria-label="论文对读" title="并排阅读两篇项目论文"><Columns2/><span>对读</span></button>}
          <button className="suppOpen" onPointerEnter={prepareFiles} onFocus={prepareFiles} onClick={()=>{prepareFiles();show({view:'supplements'})}} aria-label="项目资料" title="查找本项目的代码、数据与附录"><Paperclip/>项目资料{!!files&&<code>{files}</code>}</button>
          <span className="space"/>
          {size>1&&<><Button label="上一组文献" disabled={page===0} onClick={()=>select(page-1)}><ChevronLeft/></Button>
            <code>{digits(page+1)} / {digits(size)}</code>
            <Button label="下一组文献" disabled={page+1>=size} onClick={()=>select(page+1)}><ChevronRight/></Button></>}
        </div>
     </section>
     <div className="labRight">
      <HandOff/>
      <div className="labDraft">
       <button onClick={chooseDraft}>
         <span className="draftPaper"><Feather/></span>
         <span><small>{draft?'最近稿件 · 第 '+draft.revision+' 版':'项目稿件'}</small><b>{draft?.title||'开始撰写第一篇稿件'}</b></span>
       </button>
       {draft&&<button className="texButton" onPointerEnter={prepareTex} onFocus={prepareTex} onClick={()=>write(draft.id,undefined,true)} title="打开 LaTeX 预览">T<sub>E</sub>X</button>}
       <Button label="项目稿件" onClick={()=>show({view:'drafts'})}><ChevronRight/></Button>
      </div>
     </div>
   </div>:<div className="labGetting">
      <button onClick={importPdf}><LibraryBig/>导入论文<ArrowRight/></button>
      <button onClick={()=>navigate('writing')}><Feather/>开始写作<ArrowRight/></button>
      <button onClick={()=>show({view:'codex'})}><SquareTerminal/>连接 Codex<ArrowRight/></button>
   </div>}
   </div></main>
 </div>
}
