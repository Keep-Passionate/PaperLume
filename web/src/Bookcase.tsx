import {Scenery,ThemeSwitch} from './Scenes'
import {Reading,citation} from './catalog'
import {lazy,Suspense,useContext,useEffect,useMemo,useRef,useState} from 'react'
import {Network,Loader2,ArchiveRestore,ArrowDownWideNarrow,ArrowRight,ArrowUpRight,BookCheck,BookOpen,BookOpenText,Bookmark,Check,CheckSquare2,ChevronDown,ChevronRight,Clock3,Database,Download,Ellipsis,FilePlus2,Files,FileText,Folder,FolderInput,FolderPlus,Highlighter,Import,Languages,Layers3,LayoutGrid,LibraryBig,List,NotebookPen,PanelLeft,PenLine,Plus,Quote,Search,Settings2,Star,Tags,Trash2,UploadCloud,X} from 'lucide-react'
import {call,explain,exportPapers,notify,statusText,useEvent,useStable,type Info,type Preferences,type Patch} from './bridge'
import type {Library,Note,Paper} from './types'
import type {Overlay} from './Dialogs'
import type {ImportOp} from './main'
import {Button,Menu,Select,WindowControls} from './ui'

const Relations=lazy(()=>import('./Relations'))
interface Props {
 graphId:string;showGraph:(s:string)=>void;
 library:Library;info:Info;section:string;choose:(s:string)=>void;open:(p:Paper,page?:number,q?:string,note?:string)=>void
 patch:Patch;show:(overlay:Overlay)=>void;runImport:(op:ImportOp,extra?:Record<string,unknown>)=>Promise<void>
 refresh:()=>Promise<Library>;hidden:boolean;prefs:Preferences;setPref:(k:string,v:string)=>Promise<void>;revision:number
}
type Hit={id:string;page:number;snippet:string}
const sections=[['all','全部论文',LibraryBig],['recent','最近阅读',Clock3],['star','星标论文',Star],['notes','我的批注',Highlighter],['trash','回收站',Trash2]] as const
const pct=(p:Paper)=>p.status==='read'?100:p.status==='unread'?0:p.pages?Math.min(100,Math.round(100*p.page/p.pages)):0
function Appearance({p}:{p:Paper}){
 return <span className={'fileMark tone'+(parseInt(p.id[0],16)%4)}><FileText/><i>{p.hasPdf?'PDF':'REF'}</i></span>
}
export function Bookcase({graphId,showGraph,library,info,section,choose,open,patch,show,runImport,refresh,hidden,prefs,setPref,revision}:Props){
 const {papers,collections}=library
 const {catalog,graph}=useContext(Reading)
 const [compareIds,compare]=useState<string[]>([])
 const relations=section==='relations'
 const [query,search]=useState(''),[filter,setFilter]=useState('all'),[sort,order]=useState('added'),[limit,more]=useState(80)
 const [marked,mark]=useState<Set<string>>(new Set()),[collapsed,collapse]=useState(false)
 const [hits,match]=useState<Hit[]>([]),[notes,loadNotes]=useState<Note[]>([])
 const input=useRef<HTMLInputElement>(null), main=useRef<HTMLElement>(null)
 const alive=useMemo(()=>papers.filter(p=>!p.deletedAt),[papers])
 const byId=useMemo(()=>new Map(alive.map(p=>[p.id,p])),[alive])
 const recent=useMemo(()=>alive.filter(p=>p.openedAt&&p.hasPdf).sort((a,b)=>b.openedAt.localeCompare(a.openedAt)),[alive])
 const latest=recent[0]
 const homePick=alive.find(t=>t.hasPdf&&catalog[t.id]?.rank===1)||alive.find(t=>t.hasPdf)
 const guide=homePick?catalog[homePick.id]:undefined
 const viewKey='view.'+prefs.theme
 const tags=useMemo(()=>[...new Set(alive.flatMap(p=>p.tags))].sort(),[alive])
 const group=collections.find(c=>c.id===section)
 const tag=section.startsWith('tag:')?section.slice(4):''
 const title=sections.find(s=>s[0]===section)?.[1]??group?.name??tag
 const q=query.trim().toLocaleLowerCase()
 const noteMode=section==='notes', trash=section==='trash'
 const metadata=useMemo(()=>new Map(papers.map(p=>[p.id,[p.title,p.authors,p.year,p.venue,p.doi,p.arxiv,p.abstract,...p.tags,...p.collections].join(' ').toLocaleLowerCase()])),[papers])
 const refreshSearch=useRef<(()=>void)|null>(null)
 useEvent('indexed',()=>refreshSearch.current?.())
 useEffect(()=>{match([])},[q,trash,noteMode])
 useEffect(()=>{
   if(!q||trash||noteMode)return
   // Coalesce indexing bursts without clearing existing hits or starving a long-running query.
   let active=true,running=false,again=false,timer=0
   function queue(delay=300){
     if(running){again=true;return}
     if(!timer)timer=window.setTimeout(async()=>{
       timer=0;running=true
       try{
         const found=await call<Hit[]>('search',{query:q})
         if(active)match(found)
       }catch(e){if(active)notify(explain(e))}
       finally{
         running=false
         if(active&&again){again=false;queue()}
       }
     },delay)
   }
   refreshSearch.current=queue
   queue(120)
   return ()=>{active=false;refreshSearch.current=null;window.clearTimeout(timer)}
 },[q,trash,noteMode,papers.length,revision])
 useEffect(()=>{if(!hidden)void call<Note[]>('notes').then(loadNotes)},[hidden,revision,papers.length])
 const body=useMemo(()=>new Map(hits.map(h=>[h.id,h])),[hits])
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
 const cards=(prefs[viewKey]??(prefs.theme==='dark'?'grid':prefs.theme==='light'?prefs.view:'list'))==='grid'
 const hasBanner=section==='all'&&!q&&filter==='all'&&!marked.size
 useEffect(()=>{mark(new Set());more(80);main.current?.scrollTo(0,0)},[section,query,filter,sort])
 useEffect(()=>{search('');setFilter('all');order(section==='recent'?'opened':'added')},[section])
 function toggle(id:string){mark(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next})}
 const keyboard=useStable((e:KeyboardEvent)=>{
   if(hidden||relations)return
   if(e.ctrlKey&&['k','f'].includes(e.key.toLowerCase())){e.preventDefault();input.current?.focus();input.current?.select()}
   if(e.key==='Escape'){search('');mark(new Set());input.current?.blur()}
   if(e.ctrlKey&&e.key==='a'&&document.activeElement!==input.current&&!noteMode){e.preventDefault();mark(new Set(rows.map(p=>p.id)))}
 })
 useEffect(()=>{window.addEventListener('keydown',keyboard);return ()=>window.removeEventListener('keydown',keyboard)},[keyboard])
 function destiny(action:'trash'|'restore'|'purge',papers:Paper[]){
   const apply=async()=>{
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
   <button onClick={()=>runImport('openBib')}><Import/>从 Zotero 或书目导入</button>
   <hr/><button onClick={()=>show({kind:'edit'})}><PenLine/>手动新建条目</button></>
 }
 function actions(p:Paper){
  return <Menu label="更多操作" trigger={<Ellipsis/>}>{()=>trash?<><button onClick={()=>destiny('restore',[p])}><ArchiveRestore/>恢复</button><button className="danger" onClick={()=>destiny('purge',[p])}><Trash2/>永久删除</button></>:<>
   <button onClick={()=>{compare([]);graph(p)}}><Network/>文献关系</button>
   <button onClick={()=>show({kind:'edit',paper:p})}><PenLine/>文献信息与分类</button>
   {!p.hasPdf&&<button onClick={()=>runImport('importPdf',{attachTo:p.id})}><FilePlus2/>添加 PDF</button>}
   <button onClick={()=>patch(p.id,{status:p.status==='read'?'unread':'read'})}><BookCheck/>{p.status==='read'?'标为未读':'标为已读'}</button>
   <button onClick={()=>exportDialog([p])}><Download/>导出引用或笔记</button>
   <hr/><button className="danger" onClick={()=>destiny('trash',[p])}><Trash2/>移至回收站</button>
  </>}</Menu>
 }
 return <div className={'shell '+(collapsed?'compact':'')}>
   <aside className="sidebar">
    <div className="brand drag"><img src="/mark.svg" alt=""/><b>PaperLume</b></div>
    <div className="sideScroll">
     <h4>文献库</h4>
     {sections.map(([s,name,I])=><button key={s} title={name} className={'nav '+(section===s?'active':'')} onClick={()=>choose(s)}><I/><span>{name}</span><small>{counts[s]}</small></button>)}
     <button title="文献关系" className={'nav '+(relations?'active':'')} onClick={()=>{compare([]);choose('relations')}}><Network/><span>文献关系</span></button>
     <div className="sideTitle"><h4>我的分类</h4><Button label="新建分类" onClick={()=>show({kind:'collection'})}><Plus/></Button></div>
     {collections.map(c=><div key={c.id} className={'nav folder '+(section===c.id?'active':'')}>
       <button title={c.name} onClick={()=>choose(c.id)}><Folder color={c.color} fill={c.color+'23'}/><span>{c.name}</span></button>
       <Button label="编辑分类" onClick={()=>show({kind:'collection',group:c})}><Ellipsis/></Button>
     </div>)}
     {!collections.length&&!collapsed&&<button className="addGroup" onClick={()=>show({kind:'collection'})}><FolderPlus/>新建分类</button>}
     {!!tags.length&&!collapsed&&<><h4>标签</h4><div className="tags">{tags.map(t=><button key={t} className={tag===t?'on':''} onClick={()=>choose('tag:'+t)}># {t}</button>)}</div></>}
    </div>
    <div className="sideBottom">
     <button className="nav" title="设置" onClick={()=>show({kind:'settings'})}><Settings2/><span>偏好设置</span><kbd>Ctrl ,</kbd></button>
     <button className="local" title={'打开本地数据目录\n'+info.root} onClick={()=>call('folder')}><Database/><span>本地文献库</span><i/></button>
    </div>
   </aside>
   <div className="workbench">
    <header className="topbar drag">
     <Button label={collapsed?'展开侧栏':'收起侧栏'} onClick={()=>collapse(!collapsed)}><PanelLeft/></Button>
      {relations?<span className="muted">研究地图</span>:<div className="search no-drag"><Search/><input aria-label="搜索" ref={input} value={query} onChange={e=>search(e.target.value)} placeholder={noteMode?'搜索批注和论文标题':'搜索标题、作者、标签或全文…'}/>{query?<Button label="清空" onClick={()=>search('')}><X/></Button>:<kbd>Ctrl K</kbd>}</div>}
     <div className="space"/>
     <ThemeSwitch theme={prefs.theme} select={v=>setPref('theme',v)}/>
     <WindowControls initial={info.maximized}/>
    </header>
     {relations?<Suspense fallback={<div className="boot"><Loader2 className="spin"/></div>}><Relations papers={alive} focus={graphId} set={showGraph} open={open} startIds={compareIds}/></Suspense>:<main ref={main} onScroll={e=>{const el=e.currentTarget;if(el.scrollHeight-el.scrollTop-el.clientHeight<400)more(n=>n+80)}}>
     <div className="inner" key={section}>
       {hasBanner&&<section onPointerMove={e=>{
        const r=e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty('--drift',(e.clientX-r.left-r.width/2)*.009+'px')
       }} onPointerLeave={e=>e.currentTarget.style.setProperty('--drift','0px')} className={'banner '+(!latest?'intro':'')}>
       <Scenery theme={prefs.theme}/>
       <div className="bannerText">
       {latest?<><div className="eyebrow"><BookOpen/>继续阅读<span>·</span>第 {latest.page} 页{latest.pages>0?' / '+latest.pages:''}</div>
        <h2 title={latest.title}>{latest.title}</h2>
        <button className="primary" onClick={()=>open(latest)}>接着读 <ArrowRight/></button>
       </>:homePick?<><div className="eyebrow"><BookOpenText/>今日精读 <span>·</span> {citation(homePick)}</div>
         <h2 title={homePick.title}>{guide?.headline||homePick.title}</h2>
         <p className="lead">{guide?.subtitle?[guide.code,guide.subtitle].join('　·　'):homePick.authors||'从第 1 页开始阅读'}</p>
         <div className="buttonRow"><button className="primary" onClick={()=>open(homePick,guide?.jumps?.[0]?.page??1)}>开始精读 <ArrowRight/></button><button className="seeGraph" onClick={()=>graph(homePick)}><Network/>查看关系</button></div>
       </>:<><div className="eyebrow"><BookOpenText/>PAPERLUME  &nbsp; / &nbsp; 阅读空间</div>
        <h2>从一篇论文开始</h2>
        <p>双击段落翻译，随手标记值得重读的地方。</p>
        <button className="primary" onClick={()=>runImport('sample')}>打开示例论文 <ArrowRight/></button>
       </>}
       </div></section>}
      <div className="heading"><h1>{q?'搜索结果':title}</h1><span className="counter">{noteMode?annotations.length:rows.length}</span>
       {group&&<Button label="修改分类" onClick={()=>show({kind:'collection',group})}><PenLine/></Button>}
       <div className="space"/>
       {noteMode?<button className="secondary" disabled={!annotations.length} onClick={()=>exportPapers('md',Array.from(new Set(annotations.map(n=>byId.get(n.paperId)!))),annotations)}><Download/>导出笔记{q?' · 匹配 '+annotations.length+' 条':''}</button>:
        !trash&&<div className="split">
         <button className="primary" onClick={()=>runImport('importPdf')}><Plus/>导入论文</button>
         <Menu label="更多导入方式" cls="primary" trigger={<ChevronDown/>}>{()=>importActions()}</Menu>
        </div>}
      </div>
      {noteMode?<div className="journal">{annotations.slice(0,limit).map(n=><button className="extract" key={n.id} onClick={()=>open(byId.get(n.paperId)!,n.page,undefined,n.id)}>
       <div><span style={{background:n.color}}/>第 {n.page} 页 <span>·</span> {new Date(n.createdAt).toLocaleDateString()}</div>
       {n.text&&<blockquote>{n.text}</blockquote>}{n.comment&&<p>{n.comment}</p>}
       <footer><FileText/>{byId.get(n.paperId)?.title}<ArrowUpRight/></footer>
      </button>)}</div>:null}
      {!noteMode&&!!(alive.length||trash||q)&&<div className="controls">
       {batch.length?<><button onClick={()=>mark(new Set())}><X/>已选 {batch.length} 篇</button><button onClick={()=>mark(new Set(rows.map(p=>p.id)))}>全选</button><div className="space"/>
        {trash?<><button onClick={()=>destiny('restore',batch)}><ArchiveRestore/>恢复</button><button className="danger" onClick={()=>destiny('purge',batch)}>永久删除</button></>:<>
         {batch.length>=2&&batch.length<=4&&<button onClick={()=>{compare(batch.map(p=>p.id));graph(batch[0])}}><Network/>横向对照</button>}
         <button onClick={()=>show({kind:'batch',papers:batch,done:()=>mark(new Set())})}><FolderPlus/>加入分类</button>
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
      {!noteMode&&rows.length>0&&<div className={cards?'papers cards':'papers'}>
       {rows.slice(0,limit).map((p,i)=><article className={'paper '+(marked.has(p.id)?'marked':'')} key={p.id} onClick={e=>{if(e.ctrlKey||e.shiftKey)toggle(p.id);else startPaper(p)}} tabIndex={0}
         onKeyDown={e=>{if(e.key==='Enter'&&e.target===e.currentTarget)startPaper(p)}} onPointerEnter={()=>{if(p.hasPdf)void import('./Reader')}}>
        <div className="check" onClick={e=>{e.stopPropagation();toggle(p.id)}}>{prefs.theme==='paper'?<span className="issueNo">{String(i+1).padStart(2,'0')}<small>{p.hasPdf?'PDF':'REF'}</small></span>:<Appearance p={p}/>}<input aria-label={'选择 '+p.title} type="checkbox" checked={marked.has(p.id)} readOnly/></div>
        {cards&&<span className="cardMeta">{p.pages?p.pages+' 页':p.hasPdf?'PDF':'仅题录'}</span>}
        <div className="paperInfo">
          <h3 title={p.title}>{p.title}</h3>
          <div className="sub">{[citation(p),p.authors].filter(Boolean).join('   ·   ')||(p.hasPdf?(p.pages?p.pages+' 页':'PDF 文档'):'仅文献条目')}</div>
          {body.has(p.id)&&<div className="snippet">第 {body.get(p.id)?.page} 页 · {body.get(p.id)?.snippet}</div>}
          {p.tags.length>0&&<div className="rowTags">{p.tags.slice(0,3).map(t=><span key={t}>{t}</span>)}</div>}
        </div>
        <div className="paperTools" onClick={e=>e.stopPropagation()}>
         <Button label="查看文献关系" cls="rowGraph" onClick={()=>{compare([]);graph(p)}}><Network/></Button>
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
   </div>
 </div>
}
