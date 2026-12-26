import type {Material} from './writing/document'
import {useDesk} from './lab/types'
import ResearchHome from './lab/Home'
import {usePageIntent} from './lab/usePageIntent'
import {House,Layers2} from 'lucide-react'
import {PaperPreview} from './PaperPreview'
import {latestLookup} from './latestLookup'
import {Cover,LibraryStatus,Spotlight} from './Shelf'
import {Reading,citation} from './catalog'
import {prepareReader,graphScreen,deskScreen} from './screens'
import {useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {PanelRightOpen,Network,Feather,ArchiveRestore,ArrowDownWideNarrow,ArrowRight,ArrowUpRight,BookCheck,BookOpen,BookOpenText,Bookmark,Check,CheckSquare2,ChevronDown,ChevronRight,Clock3,Database,Download,Ellipsis,FilePlus2,Files,FileText,Folder,FolderInput,FolderPlus,Highlighter,Import,Languages,Layers3,LayoutGrid,LibraryBig,List,NotebookPen,PanelLeft,PenLine,Plus,Quote,Search,Settings2,Star,Tags,Trash2,UploadCloud,X} from 'lucide-react'
import {call,copy,explain,exportPapers,notify,statusText,useEvent,useStable,type Info,type Preferences,type Patch} from './bridge'
import type {Library,Note,Paper} from './types'
import type {Overlay} from './Dialogs'
import type {ImportOp} from './main'
import {Button,Menu,Select,WindowControls} from './ui'

let lastWarm=-Infinity
function anticipateReading(){
 // Reuse the existing parser when the paper list regains focus after a long idle.
 // Only code is warmed. No PDF data or network requests are involved.
 if(performance.now()-lastWarm<15000)return
 lastWarm=performance.now()
 prepareReader()
}
const Relations=graphScreen.View
const WritingDesk=deskScreen.View
interface Props {
 clip?:Material;tookClip:()=>void
 graphId:string;showGraph:(s:string)=>void;
 library:Library;info:Info;section:string;choose:(s:string)=>void;open:(p:Paper,page?:number,q?:string,note?:string)=>void
 patch:Patch;show:(overlay:Overlay)=>void;runImport:(op:ImportOp,extra?:Record<string,unknown>)=>Promise<void>
 refresh:()=>Promise<Library>;hidden:boolean;prefs:Preferences;setPref:(k:string,v:string)=>Promise<void>;revision:number
}
type Hit={id:string;page:number;snippet:string}
const sections=[['all','全部论文',LibraryBig],['recent','最近阅读',Clock3],['star','星标论文',Star],['notes','我的批注',Highlighter],['trash','回收站',Trash2]] as const
const pct=(p:Paper)=>p.status==='read'?100:p.status==='unread'?0:p.pages?Math.min(100,Math.round(100*p.page/p.pages)):0
export function Bookcase({clip,tookClip,graphId,showGraph,library,info,section,choose,open,patch,show,runImport,refresh,hidden,prefs,setPref,revision}:Props){
 const lab=useDesk()
 const home=section==='home'
 const {papers,collections}=library
 const {catalog,graph}=useContext(Reading)
 const [compareIds,compare]=useState<string[]>([])
 const relations=section==='relations',writing=section==='writing'
 const [preview,inspect]=useState(''),[held,hold]=useState(''),[over,dropTarget]=useState('')
 const [projectOrder,rememberOrder]=useState<string[]>([])
 const previewScope=useMemo(()=>{
   if(!home||!preview)return []
   const available=new Map(lab.projectPapers.map(p=>[p.id,p]))
   return projectOrder.map(id=>available.get(id)).filter((p):p is Paper=>!!p)
 },[home,!!preview,projectOrder,lab.projectPapers])
 const peek=(paper:Paper)=>inspect(paper.id)
 const [visited,visit]=useState(false),[showRail,revealRail]=useState(false)
 useEffect(()=>{if(writing)visit(true)},[writing])
 const [query,search]=useState(''),[filter,setFilter]=useState('all'),[sort,order]=useState('added'),[limit,more]=useState(80)
 const [marked,mark]=useState<Set<string>>(new Set()),[collapsed,collapse]=useState(false)
 const [hits,match]=useState<{term:string;items:Hit[]}>(),[notes,loadNotes]=useState<Note[]>([])
 const input=useRef<HTMLInputElement>(null), main=useRef<HTMLElement>(null)
 const alive=useMemo(()=>papers.filter(p=>!p.deletedAt),[papers])
 const byId=useMemo(()=>new Map(alive.map(p=>[p.id,p])),[alive])
 const previewPaper=home?previewScope.find(p=>p.id===preview):byId.get(preview)
 useLayoutEffect(()=>{inspect('');rememberOrder(v=>v.length?[]:v)},[section,hidden,home?lab.active?.id:undefined])
 async function classify(name:string){
   const dragged=byId.get(held)
   hold('');dropTarget('')
   if(!dragged)return
   const candidates=marked.has(dragged.id)?rows.filter(p=>marked.has(p.id)):[dragged]
   let added=0
   try{
     for(const p of candidates){
       if(p.collections.includes(name))continue
       await patch(p.id,{collections:[...p.collections,name]});added++
     }
     notify(added?added+' 篇已加入「'+name+'」':'已在「'+name+'」中')
   }catch(e){notify((added?'已加入 '+added+' 篇。':'')+explain(e))}
 }
 const recent=useMemo(()=>alive.filter(p=>p.openedAt&&p.hasPdf).sort((a,b)=>b.openedAt.localeCompare(a.openedAt)),[alive])
 const latest=recent[0]
 const coverOrder=useMemo(()=>new Map(papers.map((p,i)=>[p.id,i])),[papers])
 const finished=useMemo(()=>alive.filter(p=>p.status==='read').length,[alive])
 const viewKey='view'
 const tags=useMemo(()=>[...new Set(alive.flatMap(p=>p.tags))].sort(),[alive])
 const group=collections.find(c=>c.id===section)
 const tag=section.startsWith('tag:')?section.slice(4):''
 const title=sections.find(s=>s[0]===section)?.[1]??group?.name??tag
 const [beforeIme,holdQuery]=useState<string>()
 const q=(beforeIme??query).trim().toLocaleLowerCase()
 const noteMode=section==='notes', trash=section==='trash'
 const anticipate=usePageIntent(prefs,hidden||trash||home||!!preview||!!marked.size,section)
 const metadata=useMemo(()=>new Map((q&&!home&&!hidden?papers:[]).map(p=>[p.id,[p.title,p.authors,p.year,p.venue,p.doi,p.arxiv,p.abstract,...p.tags,...p.collections].join(' ').toLocaleLowerCase()])),[papers,!!q,home,hidden])
 const lookup=useMemo(()=>latestLookup((query:string)=>call<Hit[]>('search',{query})),[])
 const refreshSearch=useRef<(()=>void)|null>(null)
 useEvent('indexed',()=>refreshSearch.current?.())
 useEffect(()=>{
   if(home||!q||trash||noteMode){match(undefined);return}
   let timer=0,running=false,again=false,cancel:()=>void
   function done(){
     running=false
     if(again){again=false;onIndex()}
   }
   function submit(){
     timer=0
     running=true
     cancel=lookup(q,items=>{match({term:q,items});done()},err=>{notify(explain(err));done()})
   }
   // Only coalesce background indexing notifications, never user input.
   function onIndex(){
     if(running)again=true
     else if(!timer)timer=window.setTimeout(submit,300)
   }
   refreshSearch.current=onIndex
   submit()
   return ()=>{cancel();refreshSearch.current=null;window.clearTimeout(timer)}
 },[q,trash,noteMode,papers.length,revision,lookup])
 useEffect(()=>{if(!home&&!hidden&&!writing&&!relations)void call<Note[]>('notes').then(loadNotes)},[hidden,home,writing,relations,revision,papers.length])
 const body=useMemo(()=>new Map<string,Hit>(!trash&&!noteMode&&hits?.term===q?hits.items.map(h=>[h.id,h]):[]),[q,hits,trash,noteMode])
 const rows=useMemo(()=>{
  const list=(section==='recent'?recent:trash?papers.filter(p=>p.deletedAt):alive).filter(p=>
    (section!=='star'||p.starred)&&(!group||p.collections.includes(group.name))&&(!tag||p.tags.includes(tag))
    &&(filter==='all'||p.status===filter)&&(!q||metadata.get(p.id)?.includes(q)||body.has(p.id)))
  if(sort==='year')list.sort((a,b)=>b.year.localeCompare(a.year))
  if(sort==='title')list.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'))
  if(sort==='opened')list.sort((a,b)=>b.openedAt.localeCompare(a.openedAt))
  if(trash&&sort==='added')list.sort((a,b)=>b.deletedAt.localeCompare(a.deletedAt))
  return list
 },[section,alive,recent,trash,papers,group,tag,filter,q,body,metadata,sort])
 const annotations=useMemo(()=>notes.filter(n=>byId.has(n.paperId)&&(!q||[n.text,n.comment,byId.get(n.paperId)?.title].join(' ').toLowerCase().includes(q))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),[notes,byId,q])
 const counts={all:alive.length,recent:recent.length,star:alive.filter(p=>p.starred).length,trash:papers.length-alive.length,notes:notes.filter(n=>byId.has(n.paperId)).length}
 const batch=rows.filter(p=>marked.has(p.id))
 const cards=prefs[viewKey]==='grid'
 const hasBanner=section==='all'&&!q&&filter==='all'&&!marked.size
 useEffect(()=>{mark(new Set());more(80);main.current?.scrollTo(0,0)},[section,query,filter,sort])
 useEffect(()=>{search('');setFilter('all');order(section==='recent'?'opened':'added')},[section])
 function toggle(id:string){mark(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next})}
 const keyboard=useStable((e:KeyboardEvent)=>{
   if(e.isComposing)return
   if(hidden||home||relations||writing||document.querySelector('dialog[open]'))return
   if(e.ctrlKey&&!e.shiftKey&&['k','f'].includes(e.key.toLowerCase())){e.preventDefault();input.current?.focus();input.current?.select()}
   if(e.key==='Escape'){search('');mark(new Set());input.current?.blur()}
   if(e.ctrlKey&&e.key==='a'&&document.activeElement!==input.current&&!noteMode){e.preventDefault();mark(new Set(rows.map(p=>p.id)))}
 })
 useEffect(()=>{window.addEventListener('keydown',keyboard);return ()=>window.removeEventListener('keydown',keyboard)},[keyboard])
 function destiny(action:'trash'|'restore'|'purge',papers:Paper[]){
   const apply=async()=>{
     if(action!=='restore'){
       const {forgetPdf}=await import('./pdf/session')
       for(const p of papers)forgetPdf(p.id)
     }
     await call(action,{ids:papers.map(p=>p.id)})
     if(action==='purge')for(const p of papers)localStorage.removeItem('draft.'+p.id)
     await refresh();mark(new Set())
     notify(({trash:'已移至回收站',restore:'已恢复文献',purge:'已永久删除'})[action])
   }
   if(action==='purge')show({kind:'confirm',title:'永久删除 '+papers.length+' 篇论文？',detail:'本地库内的 PDF 副本、条目和批注将一起删除。原始文件不受影响。此操作无法撤销。',apply})
   else void apply()
 }
 function exportDialog(papers:Paper[]){show({kind:'export',papers})}
 function startPaper(p:Paper){const h=body.get(p.id);if(trash||marked.size)toggle(p.id);else open(p,h?.page,h?q:undefined)}
 function importActions(){
  return <><button onClick={()=>runImport('importPdf')}><FilePlus2/>选择 PDF 文件<kbd>Ctrl O</kbd></button>
   <button onClick={()=>runImport('importFolder')}><FolderInput/>导入文件夹</button>
   <button onClick={()=>show({kind:'zotero',papers:[]})}><Layers3/>联动 Zotero 本机库</button>
   <button onClick={()=>runImport('openBib')}><Import/>从 Zotero 或书目导入</button>
   <hr/><button onClick={()=>show({kind:'edit'})}><PenLine/>手动新建条目</button></>
 }
 function actions(p:Paper){
  return <Menu label="更多操作" trigger={<Ellipsis/>}>{()=>trash?<><button onClick={()=>destiny('restore',[p])}><ArchiveRestore/>恢复</button><button className="danger" onClick={()=>destiny('purge',[p])}><Trash2/>永久删除</button></>:<>
   <button onClick={()=>{compare([]);graph(p)}}><Network/>文献关系</button>
   <button onClick={()=>show({kind:'edit',paper:p})}><PenLine/>文献信息与分类</button>
   <button onClick={()=>lab.show({view:'membership',papers:[p]})}><Layers2/>所属科研项目</button>
   {!p.hasPdf&&<button onClick={()=>runImport('importPdf',{attachTo:p.id})}><FilePlus2/>添加 PDF</button>}
   <button onClick={()=>patch(p.id,{status:p.status==='read'?'unread':'read'})}><BookCheck/>{p.status==='read'?'标为未读':'标为已读'}</button>
   <button onClick={()=>show({kind:'zotero',papers:[p]})}><Layers3/>在 Zotero 中定位或收录</button>
   <button onClick={()=>copy('paperlume://paper/'+p.id)}><Quote/>复制研光链接</button>
   <button onClick={()=>exportDialog([p])}><Download/>导出引用或笔记</button>
   <hr/><button className="danger" onClick={()=>destiny('trash',[p])}><Trash2/>移至回收站</button>
  </>}</Menu>
 }
 const compact=writing?!showRail:collapsed
 return <div className={'shell '+(compact?'compact ':'')+(writing?'writingMode':home?'homeMode':'')}>
   {!home&&<aside className="sidebar">
    <div className="brand drag"><svg viewBox="0 0 40 40" aria-hidden="true" fill="none">
     <g stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round"><path d="M2 12 13 15 20 21 27 15 38 12 V31 L27 32 20 36 13 32 2 31Z"/><path d="M20 21V36 M6 18 14 20 20 25 26 20 34 18 M6 23 14 25 20 30 26 25 34 23"/></g>
     <path d="M20 0Q21 8 29 9Q21 10 20 18Q19 10 11 9Q19 8 20 0Z" fill="currentColor"/></svg><b>研光<span>PaperLume</span></b></div>
    <div className="sideScroll">
     <button title="科研工作台 · Alt Home" className="nav homeNav" onClick={()=>choose('home')}><House/><span>科研工作台</span><kbd>Alt H</kbd></button>
     <h4>文献库</h4>
     {sections.map(([s,name,I])=><button key={s} title={name} className={'nav '+(section===s?'active':'')} onClick={()=>choose(s)}><I/><span>{name}</span><small>{counts[s]}</small></button>)}
     <button title="文献关系" onPointerEnter={graphScreen.prepare} onFocus={graphScreen.prepare} className={'nav '+(relations?'active':'')} onClick={()=>{compare([]);choose('relations')}}><Network/><span>文献关系</span></button>
     <button title="写作台 · Ctrl J" className={'nav writerNav '+(writing?'active':'')} onPointerEnter={deskScreen.prepare} onFocus={deskScreen.prepare} onClick={()=>choose('writing')}><Feather/><span>写作台</span><kbd>Ctrl J</kbd></button>
     <div className="sideTitle"><h4>我的分类</h4><Button label="新建分类" onClick={()=>show({kind:'collection'})}><Plus/></Button></div>
     {collections.map(c=><div key={c.id} className={'nav folder '+(section===c.id?'active ':'')+(held?'receptive ':'')+(over===c.id?'receiving':'')}
      onDragOver={e=>{if(held&&e.dataTransfer.types.includes('application/x-paperlume-paper')){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';dropTarget(c.id)}}}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null)&&over===c.id)dropTarget('')}}
      onDrop={e=>{if(!held||!e.dataTransfer.types.includes('application/x-paperlume-paper'))return;e.preventDefault();e.stopPropagation();void classify(c.name)}}>
       <button title={c.name} onClick={()=>choose(c.id)}><Folder color={c.color} fill={c.color+'23'}/><span>{c.name}</span></button>
       <Button label="编辑分类" onClick={()=>show({kind:'collection',group:c})}><Ellipsis/></Button>
     </div>)}
     {!collections.length&&!compact&&<button className="addGroup" onClick={()=>show({kind:'collection'})}><FolderPlus/>新建分类</button>}
     {!!tags.length&&!compact&&<><h4>标签</h4><div className="tags">{tags.map(t=><button key={t} className={tag===t?'on':''} onClick={()=>choose('tag:'+t)}># {t}</button>)}</div></>}
    </div>
    <div className="sideBottom">
     <button className="nav" title="设置" onClick={()=>show({kind:'settings'})}><Settings2/><span>偏好设置</span><kbd>Ctrl ,</kbd></button>
     <LibraryStatus count={alive.length} finished={finished} open={()=>call('folder')}/>
    </div>
   </aside>}
   <div className="workbench">
    {(visited||writing)&&<div className="writingMount" style={{display:writing?'contents':'none'}}><WritingDesk clip={clip} tookClip={tookClip} info={info} papers={alive} open={open} hidden={!writing||hidden} rail={showRail} toggleRail={()=>revealRail(!showRail)} settings={()=>show({kind:'settings'})}/></div>}
    {home&&<ResearchHome prefs={prefs} light={prefs.theme==='light'} info={info} hidden={hidden} inspect={(p,scope)=>{rememberOrder(scope.map(t=>t.id));peek(p)}} graph={p=>{compare([]);graph(p)}} importPdf={()=>runImport('importPdf')}/>}
    {!writing&&!home&&<header className="topbar drag">
     <Button label={collapsed?'展开侧栏':'收起侧栏'} onClick={()=>collapse(!collapsed)}><PanelLeft/></Button>
      {relations?<span className="muted">研究地图</span>:<div className="search no-drag"><Search/><input aria-label="搜索" ref={input} value={query}
        onCompositionStart={()=>holdQuery(query)} onCompositionEnd={e=>{search(e.currentTarget.value);holdQuery(undefined)}} onBlur={()=>holdQuery(undefined)}
        onChange={e=>search(e.target.value)} placeholder={noteMode?'搜索批注和论文标题':'搜索标题、作者、标签或全文…'}/>{query?<Button label="清空" onClick={()=>search('')}><X/></Button>:<kbd>Ctrl K</kbd>}</div>}
     <div className="space"/>
     {!trash&&!relations&&!noteMode&&<div className="split">
         <button className="primary" onClick={()=>runImport('importPdf')}><Plus/>导入论文</button>
         <Menu label="更多导入方式" cls="primary" trigger={<ChevronDown/>}>{()=>importActions()}</Menu>
        </div>}
     <WindowControls initial={info.maximized}/>
    </header>}
     {writing||home?null:relations?<Relations papers={alive} focus={graphId} set={showGraph} open={open} startIds={compareIds}/>:<main className="shelf" ref={main} onScroll={e=>{const el=e.currentTarget;if(el.scrollHeight-el.scrollTop-el.clientHeight<400)more(n=>n+80)}}>
     <div className="inner" key={section}>
       {hasBanner&&<Spotlight key={latest?.id||'fresh'} library={alive} last={latest} open={open} peek={peek} sample={()=>runImport('sample')}/>}
      <div className={'libraryTools '+(noteMode?'solo':'')+(batch.length?' selectMode':'')}>
      <div className="heading"><h1 title={title}>{q?'搜索结果':title}</h1><span className="counter">{noteMode?annotations.length:rows.length}</span>
       {group&&<Button label="修改分类" onClick={()=>show({kind:'collection',group})}><PenLine/></Button>}
       <div className="space"/>
       {noteMode?<button className="secondary" disabled={!annotations.length} onClick={()=>exportPapers('md',Array.from(new Set(annotations.map(n=>byId.get(n.paperId)!))),annotations)}><Download/>导出笔记{q?' · 匹配 '+annotations.length+' 条':''}</button>:
        null}
      </div>
      {!noteMode&&!!(alive.length||trash||q)&&<div className="controls">
       {batch.length?<><button onClick={()=>mark(new Set())}><X/>已选 {batch.length} 篇</button><button onClick={()=>mark(new Set(rows.map(p=>p.id)))}>全选</button><div className="space"/>
        {trash?<><button onClick={()=>destiny('restore',batch)}><ArchiveRestore/>恢复</button><button className="danger" onClick={()=>destiny('purge',batch)}>永久删除</button></>:<>
         {batch.length>=2&&batch.length<=4&&<button onClick={()=>{compare(batch.map(p=>p.id));graph(batch[0])}}><Network/>横向对照</button>}
         <button onClick={()=>lab.show({view:'membership',papers:batch})}><Layers2/>项目</button>
         <button onClick={()=>show({kind:'batch',papers:batch,done:()=>mark(new Set())})}><FolderPlus/>加入分类</button>
         <button onClick={()=>show({kind:'zotero',papers:batch})}><Layers3/>Zotero</button>
          <button onClick={()=>exportDialog(batch)}><Download/>导出</button><button onClick={()=>destiny('trash',batch)}><Trash2/>移至回收站</button>
        </>}</>:<>
        <div className="filters">{Object.entries({all:'全部',unread:'未读',reading:'在读',read:'已读'}).map(([k,v])=><button className={k===filter?'selected':''} key={k} onClick={()=>setFilter(k)}>{v}</button>)}</div>
        <div className="space"/>
        <Select value={sort} options={{added:trash?'删除时间':'添加时间',opened:'最近阅读',year:'出版年份',title:'标题顺序'}} label="排序" onChange={order}/>
        <Button label="选择论文" disabled={!rows.length} onClick={()=>mark(new Set(rows.map(p=>p.id)))}><CheckSquare2/></Button>
        <Button label="导出当前列表" disabled={!rows.length} onClick={()=>exportDialog(rows)}><Download/></Button>
        <i className="divider"/><Button label="列表视图" active={!cards} onClick={()=>setPref(viewKey,'list')}><List/></Button>
        <Button label="卡片视图" active={cards} onClick={()=>setPref(viewKey,'grid')}><LayoutGrid/></Button>
       </>}
      </div>}
      </div>
      {noteMode?<div className="journal">{annotations.slice(0,limit).map(n=><button className="extract" key={n.id} onClick={()=>open(byId.get(n.paperId)!,n.page,undefined,n.id)}>
       <div><span style={{background:n.color}}/>第 {n.page} 页 <span>·</span> {new Date(n.createdAt).toLocaleDateString()}</div>
       {n.text&&<blockquote>{n.text}</blockquote>}{n.comment&&<p>{n.comment}</p>}
       <footer><FileText/>{byId.get(n.paperId)?.title}<ArrowUpRight/></footer>
      </button>)}</div>:null}
      {!noteMode&&rows.length>0&&<div className={cards?'papers cards':'papers'}>
       {rows.slice(0,limit).map((p,i)=><article className={'paper '+(marked.has(p.id)?'marked':'')} key={p.id} onClick={e=>{if(e.ctrlKey||e.shiftKey)toggle(p.id);else startPaper(p)}} tabIndex={0}
         draggable={!trash} onDragStart={e=>{if(trash)return;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-paperlume-paper',p.id);hold(p.id)}}
         onDragEnd={()=>{hold('');dropTarget('')}} onKeyDown={e=>{
            if(e.target!==e.currentTarget)return
            if(e.key==='Enter')startPaper(p)
            if(!trash&&e.key===' '){e.preventDefault();peek(p)}
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();const adjacent=e.key==='ArrowDown'?e.currentTarget.nextElementSibling:e.currentTarget.previousElementSibling;(adjacent as HTMLElement|null)?.focus()}
         }} onPointerEnter={e=>{if(!trash&&!marked.size)anticipate(e,p,body.get(p.id)?.page)}} onFocus={()=>{if(p.hasPdf)anticipateReading()}}>
        <div className="check" onClick={e=>{e.stopPropagation();toggle(p.id)}}><Cover paper={p} index={coverOrder.get(p.id)??i}/><input aria-label={'选择 '+p.title} type="checkbox" checked={marked.has(p.id)} readOnly/></div>
        {cards&&<span className="cardMeta">{p.pages?p.pages+' 页':p.hasPdf?'PDF':'仅题录'}</span>}
        <div className="paperInfo">
          <h3 title={p.title}>{p.title}</h3>
          <div className="sub" title={p.authors}>
           <strong>{p.venue||p.year?citation(p):p.hasPdf?'PDF':'仅题录'}</strong>
           {!p.hasPdf&&<em>待补全文</em>}{p.authors&&<span>{p.authors}</span>}
          </div>
          {body.has(p.id)&&<div className="snippet">第 {body.get(p.id)?.page} 页 · {body.get(p.id)?.snippet}</div>}
          {p.tags.length>0&&<div className="rowTags">{p.tags.slice(0,3).map(t=><button key={t} onClick={e=>{e.stopPropagation();choose('tag:'+t)}}>{t}</button>)}</div>}
        </div>
        <div className="paperTools" onClick={e=>e.stopPropagation()}>
         {!trash&&<Button label="论文速览 · 空格" cls="rowPeek" onClick={()=>peek(p)}><PanelRightOpen/></Button>}
         {!trash&&<Button label="查看文献关系" cls="rowGraph" onClick={()=>{compare([]);graph(p)}}><Network/></Button>}
         <div className={'readStatus '+p.status}><Select label="阅读状态" value={p.status} options={statusText} onChange={status=>patch(p.id,{status:status as Paper['status']})}/>{p.status==='reading'&&!!p.pages&&<i><b style={{width:pct(p)+'%'}}/></i>}</div>
         {!trash&&<Button label={p.starred?'取消星标':'加星标'} cls={p.starred?'starred':''} onClick={()=>patch(p.id,{starred:!p.starred})}><Star fill={p.starred?'currentColor':'none'}/></Button>}
         {actions(p)}
        </div>
       </article>)}
      </div>}
      {!alive.length&&section==='all'&&!q?<div className="onboard">
       <button className="dropArea" onClick={()=>runImport('importPdf')}><span className="uploadIcon"><UploadCloud/></span><b>把 PDF 拖到这里</b><span>或点击选择文件，支持一次导入多篇论文</span></button>
       <div className="quick">
        <button onClick={()=>runImport('importFolder')}><span><FolderInput/></span><div><b>导入文件夹</b><small>包含子文件夹中的 PDF</small></div><ChevronRight/></button>
        <button onClick={()=>runImport('openBib')}><span><Layers3/></span><div><b>从 Zotero 迁移</b><small>RDF、BibTeX、RIS、CSL JSON</small></div><ChevronRight/></button>
        <button onClick={()=>show({kind:'edit'})}><span><NotebookPen/></span><div><b>新建文献条目</b><small>先保存题录，稍后添加附件</small></div><ChevronRight/></button>
       </div>
      </div>:!(noteMode?annotations.length:rows.length)&&<div className="empty"><BookOpenText/>{q?'没有找到相关内容':noteMode?'选中文字并高亮，批注会汇集在这里':trash?'回收站是空的':'这里还没有论文'}</div>}
     </div>
    </main>}
    {previewPaper&&!hidden&&!writing&&!relations&&<PaperPreview paper={previewPaper} rows={home?previewScope:rows} peek={peek} dismiss={()=>inspect('')} patch={patch} prefs={prefs} open={open}
       edit={paper=>show({kind:'edit',paper})} attach={paper=>void runImport('importPdf',{attachTo:paper.id})}/>}
   </div>
 </div>
}
