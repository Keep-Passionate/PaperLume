import {screen} from './screens'
import {readingSize} from './ReadingDock'
import type {LinkedMode} from './LinkedReading'
import type {Material} from './writing/document'
import {Reading} from './catalog'
import {readingCache} from './mind/readingCache'
import {panelWidth} from './lab/usePageIntent'
import {TrailBar} from './lab/TrailBar'
import {PageTrail} from './PageTrail'
import {NotesPane} from './NotesPane'
import {useNoteDrafts} from './useNoteDrafts'
import {useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Columns2,ArrowLeft,ArrowUpRight,BookCheck,BookOpenText,ChevronDown,ChevronLeft,ChevronRight,ChevronUp,Copy,Feather,FileText,FolderTree,Link2,Layers3,Languages,ListTree,Loader2,Maximize2,Minimize2,Minus,Network,NotebookPen,PanelRight,PenLine,Plus,Search,Settings2,Star,Waypoints,X} from 'lucide-react'
import {PdfView,type PdfHandle,type PdfSelection,type OutlineItem} from './pdf/PdfView'
import type {Note,Paper,Rect} from './types'
import type {OpenPaper} from './main'
import type {Overlay} from './Dialogs'
import {TranslatePanel,type TranslationRequest,type Source} from './TranslatePanel'
import {Button,Menu,Palette,Select,WindowControls} from './ui'
import {call,colors,copy,notify,useStable,type Info,type Patch,type Preferences} from './bridge'
import './reader.css'
const ReadingRoom=screen(()=>import('./lab/ReadingRoom'),<div className="boot"><Loader2 className="spin"/>打开本篇资料</div>).View
const mindScreen=screen(()=>import('./mind/MindMap'),<div className="boot"><Loader2 className="spin"/>整理阅读结构</div>)
const MindMap=mindScreen.View
interface Props {extract:(item:Material)=>void;origin?:string;paper:Paper;route:OpenPaper;info:Info;prefs:Preferences;patch:Patch;show:(v:Overlay)=>void;back:()=>void;setPref:(k:string,v:string)=>Promise<void>}
type Tool='译文'|'批注'|'目录'|'研读'
const emptyNote=(paperId:string,s:Source,color:string,comment=''):Note=>({id:'',paperId,...s,color,comment,createdAt:''})
import {useDesk} from './lab/types'
import {Paperclip,MessagesSquare,FolderPlus as ProjectFolder} from 'lucide-react'
export default function Reader({extract,origin,paper:p,route,info,prefs,patch,show,back,setPref}:Props){
 const workspace=useDesk()
 const {catalog,graph}=useContext(Reading)
 const guide=catalog[p.id]
 const research=useMemo(()=>readingCache(workspace.active?.id||''),[workspace.active?.id,workspace.revision,p.id])
 const prepareMind=()=>{
   mindScreen.prepare()
   if(workspace.overview?.papers.includes(p.id))research.prepare(p.id,workspace.overview.questions?.[p.id]?.revision)
 }
 const initial=useRef(route.page||route.resume||p.page||1)
 const pdf=useRef<PdfHandle>(null), finder=useRef<HTMLInputElement>(null)
 const [page,setPage]=useState(initial.current),[number,editNumber]=useState(String(page)),[pages,setPages]=useState(0)
 const [outline,toc]=useState<OutlineItem[]>([])
 const shelf=useNoteDrafts(p.id)
 const {book,notes,drafts,editor,loaded}=shelf
 const [selection,select]=useState<PdfSelection|null>(null),[color,paint]=useState(colors[0])
 const [zoom,setZoom]=useState<number|'width'|'page'>('width'),[level,scale]=useState(1)
 const [tab,choose]=useState<Tool>(route.note?'批注':'译文'),[side,toggle]=useState(true),[focus,expand]=useState(false),[mind,map]=useState(false)
 const linked=prefs.linkedReading==='text'||prefs.linkedReading==='paper'
 const readingTogether=linked&&side&&tab==='译文'
 const showSide=side&&(!focus||readingTogether)
 const [hasSpread,spread]=useState(false)
 function linkMode(mode:LinkedMode|'off'){
    if(mode!=='off'){choose('译文');toggle(true)}
    if(mode==='text'){setFind(false);clear()}
    void setPref('linkedReading',mode)
 }
 function toggleLinked(){
   linkMode(readingTogether?'off':prefs.linkedReading==='paper'?'paper':'text')
 }
 function adjustText(by:number){
    void setPref('readingSize',String(by?Math.max(14,Math.min(21,readingSize(prefs)+by)):16))
 }
 const mapPanel=useRef<HTMLDivElement>(null)
 const mapButton=useRef<HTMLButtonElement>(null)
 useLayoutEffect(()=>{
   if(!mind)return
   mapPanel.current?.focus({preventScroll:true})
   const trigger=mapButton.current
   return ()=>{if(trigger?.isConnected)queueMicrotask(()=>trigger.focus({preventScroll:true}))}
 },[mind])
 const [request,send]=useState<TranslationRequest>()
 const [composing,compose]=useState(false)
 const [find,searching]=useState(!!route.query),[query,search]=useState(route.query||''),[matches,found]=useState({current:0,total:0,done:true})
 const wide=hasSpread&&readingTogether&&!find&&prefs.linkedReading==='text'
 const [width,resize]=useState(()=>panelWidth(prefs.panelWidth))
 const lastPageSent=useRef(initial.current), noteInput=useRef<HTMLTextAreaElement>(null)
 const hydrated=useRef(false)
 useEffect(()=>{
   if(!loaded || hydrated.current)return
   hydrated.current=true
   const note=notes.find(n=>n.id===route.note)
   if(note){book.open(note);pdf.current?.goTo(note.page,note.rects[0])}
   else if(drafts.length&&!route.query&&!route.page){
     if(!editor)book.resume(drafts[0])
     choose('批注')
   }
 },[loaded,book,notes,drafts,route,editor])
 useEffect(()=>{
   const flush=()=>void book.flush()
   window.addEventListener('blur',flush)
   window.addEventListener('pagehide',flush)
   return ()=>{window.removeEventListener('blur',flush);window.removeEventListener('pagehide',flush)}
 },[book])
 useEffect(()=>{
    if(!pages||composing)return
    // PdfSession invalidates stale searches on every query change.
    pdf.current?.search(find?query:'')
 },[query,find,pages,composing])
 const onPage=useStable((n:number)=>{
   setPage(n);editNumber(String(n))
   if(lastPageSent.current===n)return
   lastPageSent.current=n
   void patch(p.id,{page:n},route.project).catch(()=>{
     if(lastPageSent.current===n)lastPageSent.current=0
     notify('阅读进度暂未保存。')
   })
 })
 const [passage,locate]=useState<{page:number;text:string}>()
 const [cue,mark]=useState<{page:number;rects:Rect[]}>()
 const timer=useRef(0),tracing=useRef(0)
 useEffect(()=>()=>{clearTimeout(timer.current);tracing.current++},[])
 const trace=useStable(async(n:number,i:number,source:string)=>{
   const version=++tracing.current
   const blocks=await pdf.current?.getPageParagraphs(n).catch(()=>[])
   if(version!==tracing.current)return
   const item=blocks?.[i]
   if(!item?.rects.length||item.text.trim()!==source.trim()){
     notify('没有找到完全一致的段落，已定位到这一页。');go(n);return
   }
   go(n,item.rects[0])
   mark({page:n,rects:item.rects})
   clearTimeout(timer.current)
   timer.current=window.setTimeout(()=>mark(undefined),2800)
 })
 const locateGroup=useStable((n:number,rects:Rect[])=>{
    tracing.current++
    clearTimeout(timer.current)
    go(n,rects[0])
    mark(rects.length?{page:n,rects}:undefined)
    if(rects.length)timer.current=window.setTimeout(()=>mark(undefined),2800)
 })
 const getText=useStable((n:number)=>pdf.current?.getPageText(n)??Promise.resolve(''))
 function go(n:number,r?:Rect){pdf.current?.goTo(Math.max(1,Math.min(n,pages||n)),r)}
 function readAt(n:number,text?:string){
   if(text){setFind(false);locate({page:n,text})}
   go(n)
 }
 function showTab(t:Tool){choose(t);toggle(true);expand(false)}
 function chooseNote(n:Note){book.open(n);showTab('批注');go(n.page,n.rects[0])}
 function clear(){select(null);pdf.current?.clearSelection()}
 function highlight(c:string){
   if(!selection)return
   if(!loaded){notify('批注正在读取，请稍后重试。');return}
   paint(c)
   void book.quickSave(emptyNote(p.id,{page:selection.page,text:selection.text,rects:selection.rects},c))
   clear()
 }
 function addNote(){
   showTab('批注')
   if(!loaded){notify('请先等待本地草稿读取完成。');return}
   book.open(emptyNote(p.id,{page:selection?.page||page,text:selection?.text||'',rects:selection?.rects||[]},color))
   clear();requestAnimationFrame(()=>noteInput.current?.focus())
 }
 function translate(){
   if(!selection)return
   showTab('译文')
   send({source:{page:selection.page,text:selection.text,rects:selection.rects},fire:true});clear()
 }
 function setFind(open:boolean){
   searching(open)
   if(!open)compose(false)
   if(open)requestAnimationFrame(()=>{finder.current?.focus();finder.current?.select()})
 }
 function zoomBy(step:number){setZoom(Math.min(5,Math.max(.25,Math.round((level+step)*100)/100)))}
 const key=useStable((e:KeyboardEvent)=>{
   if(e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return
   if(e.key==='Escape'){
     if(mind)map(false)
     else if(selection)clear()
     else if(find)setFind(false)
     else if(editor&&tab==='批注'&&side&&!focus)book.hide()
     else if(focus)expand(false)
     else if(wide)linkMode('paper')
     else back()
     return
   }
   if(mind)return
   if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();setFind(true);return}
   if(e.key==='F11'){e.preventDefault();expand(!focus);return}
   if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)return
   if(e.altKey&&!e.ctrlKey&&e.key.toLowerCase()==='b'){e.preventDefault();toggleLinked();return}
   if(wide&&e.ctrlKey&&['+','=','-','0'].includes(e.key)){e.preventDefault();adjustText(e.key==='0'?0:e.key==='-'?-1:1);return}
   if(e.altKey&&['t','h'].includes(e.key.toLowerCase())){e.preventDefault();if(e.key.toLowerCase()==='t')translate();else highlight(color)}
   if(e.ctrlKey&&['+','=','-','0'].includes(e.key)){e.preventDefault();if(e.key==='0')setZoom('width');else zoomBy(e.key==='-'?-.1:.1)}
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();go(page+(e.key==='ArrowLeft'?-1:1))}
 })
 useEffect(()=>{window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)},[key])
 function drag(e:React.PointerEvent){
  e.currentTarget.setPointerCapture(e.pointerId)
  const el=e.currentTarget as HTMLElement
  let current=width
  el.onpointermove=ev=>{current=Math.round(Math.min(innerWidth*.48,Math.max(285,innerWidth-ev.clientX)));resize(current)}
  el.onlostpointercapture=()=>{el.onpointermove=null;void setPref('panelWidth',String(current))}
 }
 const currentSection=outline.findLastIndex(item=>item.page<=page)
 const selectedTool=selection&&<>
   <div className="bubble" style={{left:Math.max(206,Math.min(innerWidth-206,selection.x)),top:selection.y>140?selection.y-51:Math.max(106,selection.y+25)}} onMouseDown={e=>e.preventDefault()}>
    <button className="translateBtn" onClick={translate}><Languages/>翻译</button>
    <i/><Button label="复制选文" onClick={()=>copy(selection.text)}><Copy/></Button>
    <Button label="添加批注" onClick={addNote}><NotebookPen/></Button>
      <Button label="摘录到写作台" onClick={()=>{
        if(selection.text.length>3200){notify('每次最多摘录 3,200 个字符，请缩短选区。');return}
        const item:Material={kind:'paper',name:p.title,id:crypto.randomUUID(),text:selection.text,paperId:p.id,page:selection.page}
        if(workspace.active&&origin!=='写作台')workspace.show({view:'toDraft',id:'',item})
        else extract(item)
      }}><Feather/></Button>
    {workspace.active&&<Button label="把选文交给 Codex" onClick={()=>{
       if(selection.text.length>24000){notify('请选取较短的段落再提问。');return}
       workspace.show({view:'capture',seed:{kind:'question',paper:p.id,page:selection.page,quote:selection.text}})
    }}><MessagesSquare/></Button>}
    <Palette value={color} options={colors} onChange={highlight}/>
   </div>
 </>
 return <div className={'reader'+(focus?' focused':'')}>
  <div className="readerTitle drag"><button className="back" onClick={back}><ArrowLeft/>{origin||'文献库'}</button><i className="divider"/>
    <FileText className="reader-doc-icon" size={16} aria-hidden="true"/>
    <h3 title={p.title}>{p.title}</h3>
    <Button label={p.starred?'取消星标':'加星标'} cls={p.starred?'starred':''} onClick={()=>patch(p.id,{starred:!p.starred})}><Star fill={p.starred?'currentColor':'none'}/></Button>
    <div className="space"/>
    {!!p.resourceCount&&<button className="lineBtn readerMaterial" aria-label="本篇资料" title="查看本篇的代码、数据和附件" onClick={()=>workspace.show({view:'resources',paper:p.id})}><Paperclip/><span>资料</span>{p.resourceCount}</button>}
    <button className="lineBtn reader-graph" onClick={()=>graph(p)}><Waypoints/>文献关系</button>
    <i className="divider reader-pref-divider"/>
    <Menu label="联动与链接" trigger={<Link2/>}>{()=> <>
        <button onClick={()=>workspace.show({view:'resources',paper:p.id})}><Paperclip/>补充资料 {p.resourceCount||''}</button>
        {workspace.projectPapers.some(t=>t.id===p.id)&&workspace.projectPapers.some(t=>t.hasPdf&&t.id!==p.id)&&<button onClick={()=>workspace.show({view:'compare',left:p.id,leftPage:page})}><Columns2/>与另一篇对读</button>}
        {workspace.overview?.papers.includes(p.id)&&<button onClick={()=>workspace.show({view:'plan',first:{paper:p.id,page}})}><Waypoints/>从本页规划精读路线</button>}
        <button onClick={()=>workspace.show({view:'membership',papers:[p]})}><ProjectFolder/>所属科研项目</button>
        {workspace.active&&<button onClick={()=>workspace.show({view:'capture',seed:{kind:'question',paper:p.id,page}})}><MessagesSquare/>就本页向 Codex 提问</button>}
        <button onClick={()=>copy('paperlume://paper/'+p.id+'?page='+page)}><Link2/>复制本页研光链接</button>
        <button onClick={()=>show({kind:'zotero',papers:[p]})}><Layers3/>在 Zotero 中定位或收录</button>
      </>}</Menu>
      <Button label="文献信息"  onClick={()=>show({kind:'edit',paper:p})}><PenLine/></Button>
    <Button label="设置" onClick={()=>show({kind:'settings'})}><Settings2/></Button>
    <WindowControls initial={info.maximized}/>
  </div>
  <div className="readerStage">
  <div className="readerPlane" aria-hidden={mind||undefined}>
  <div className="readerBar">
   <div className="reader-actions reader-browse" role="group" aria-label="浏览论文">
    <Button cls="reader-label" label="目录" active={side&&tab==='目录'&&!focus} onClick={()=>showTab('目录')}><ListTree/><span>目录</span></Button>
    <Button cls="reader-label" label="查找 Ctrl F" active={find} onClick={()=>setFind(!find)}><Search/><span>查找</span><kbd>Ctrl F</kbd></Button>
   </div>
   <div className="reader-actions reader-position" role="group" aria-label="翻页与缩放">
    <Button label="上一页" disabled={page<=1} onClick={()=>go(page-1)}><ChevronLeft/></Button>
    <input className="pageNo" aria-label="页码" value={number} onFocus={e=>e.target.select()} onChange={e=>editNumber(e.target.value.replace(/\D/g,''))} onBlur={()=>{go(Number(number)||page);editNumber(String(Math.min(pages||page,Number(number)||page)))}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
    <span className="total">/ {pages||'–'}</span><Button label="下一页" disabled={page>=pages} onClick={()=>go(page+1)}><ChevronRight/></Button>
    <i className="divider"/>
    {wide?<><Button label="缩小联读字号" onClick={()=>adjustText(-1)} disabled={readingSize(prefs)<=14}><Minus/></Button>
      <button className="linkedSize" title="恢复默认字号" onClick={()=>adjustText(0)}>字号 {readingSize(prefs)}</button>
      <Button label="增大联读字号" onClick={()=>adjustText(1)} disabled={readingSize(prefs)>=21}><Plus/></Button>
      </>:<><Button label="缩小" onClick={()=>zoomBy(-.12)}><Minus/></Button>
    <Select label="缩放" value={String(zoom)} options={{width:'适合宽度',page:'适合页面',...Object.fromEntries([.5,.75,1,1.25,1.5,1.75,2,2.5,3,...typeof zoom==='number'?[zoom]:[]].map(v=>[String(v),Math.round(v*100)+'%']))}} onChange={v=>setZoom(v==='width'||v==='page'?v:Number(v))}/>
    <Button label="放大" onClick={()=>zoomBy(.12)}><Plus/></Button></>}
   </div>
   <div className="reader-actions reader-modes" role="group" aria-label="阅读工具">
    <button className="lineBtn reader-linked" title="双语联读 · Alt + B" aria-label="双语联读" aria-pressed={readingTogether} onClick={toggleLinked}><Languages/><span>双语联读</span></button>
    <button ref={mapButton} className="lineBtn reader-map" onFocus={prepareMind} onPointerEnter={prepareMind} disabled={!pages} onClick={event=>{event.currentTarget.blur();clear();map(true)}}><Network/>思维导图</button>
    <i className="divider"/>
    <Button cls="reader-label" label="标为已读" active={p.status==='read'} onClick={()=>patch(p.id,{status:p.status==='read'?'reading':'read'})}><BookCheck/><span>{p.status==='read'?'已读':'标为已读'}</span></Button>
    <Button cls="reader-label" label="专注阅读 F11" active={focus} onClick={()=>expand(!focus)}>{focus?<Minimize2/>:<Maximize2/>}<span>{focus?'退出专注':'专注'}</span></Button>
    <Button label="显示或隐藏侧栏" active={showSide} onClick={()=>{if(focus&&!showSide)expand(false);toggle(!showSide)}}><PanelRight/></Button>
   </div>
  </div>
  {route.study&&<TrailBar hidden={focus} ready={!!pages&&prefs.preloadPage!=='off'} viewWidth={()=>showSide?pdf.current?.width()||0:0} study={route.study} paper={p.id} go={go} selection={selection}/>}
  <div className={'readerBody'+(wide?' hasSpread':'')+(readingTogether?' linkedOn':'')} style={{'--side-width':width+'px'} as React.CSSProperties}>
   <div className="canvasArea" inert={wide}>
    {pages>0&&<PageTrail pdf={pdf} pages={pages} page={page} guide={guide} outline={outline} notes={notes} go={go}/>}
    <PdfView ref={pdf} covered={mind||wide} cue={cue} passage={passage} highlight={find?undefined:passage?.text??route.highlight} url={'https://papers.paperlume.invalid/'+p.id+'.pdf'} initialPage={initial.current} zoom={zoom} notes={notes}
      onPage={onPage} onReady={r=>{setPages(r.pages);toc(r.outline);if(r.pages!==p.pages)void patch(p.id,{pages:r.pages})}}
      onSelect={select} onNote={id=>{const n=notes.find(t=>t.id===id);if(n)chooseNote(n)}}
      onError={notify} onZoom={setZoom} onSearch={found} onZoomLevel={scale} onExternalLink={url=>call('link',{url})}/>
    {find&&<div className="finder"><Search/><input ref={finder} value={query} placeholder="在论文中查找…" onCompositionStart={()=>compose(true)} onCompositionEnd={e=>{search(e.currentTarget.value);compose(false)}} onBlur={()=>compose(false)}
      onChange={e=>search(e.target.value)} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&!composing&&e.key==='Enter')pdf.current?.nextMatch(e.shiftKey)}}/>
     <span>{matches.done?matches.current+' / '+matches.total:'查找中'}</span>
     <Button label="上一个" onClick={()=>pdf.current?.nextMatch(true)}><ChevronUp/></Button><Button label="下一个" onClick={()=>pdf.current?.nextMatch()}><ChevronDown/></Button>
     <Button label="结束查找" onClick={()=>setFind(false)}><X/></Button></div>}
    {selectedTool}
   </div>
   <aside className="tools" style={{width,display:showSide?'flex':'none'}}>
    <div className="sash" onPointerDown={drag}/>
    <div className="tabs" data-active={tab}>{(['译文','批注','目录','研读'] as const).map((t,i)=><button key={t} aria-pressed={tab===t} className={tab===t?'active':''} onClick={()=>choose(t)}>{[<Languages/>,<NotebookPen/>,<ListTree/>,<BookOpenText/>][i]}{t}{i===1&&notes.length>0?<small>{notes.length}</small>:null}{i===1&&drafts.length>0&&<i className="draft-badge" title={'保留了 '+drafts.length+' 份草稿'}/>}</button>)}</div>
    <div className="pane" hidden={tab!=='译文'}>
     <TranslatePanel trace={trace} shown={showSide&&tab==='译文'&&!mind}
       link={linked?{pdf,mode:!find&&prefs.linkedReading==='text'?'text':'paper',change:linkMode,resize:spread,locate:locateGroup}:undefined} paperId={p.id} page={page} pages={pages} available={info.keyAvailable} prefs={prefs} selection={selection} request={request}
       guide={guide} abstract={p.abstract} getText={getText} setPref={setPref} settings={()=>show({kind:'settings'})} goTo={n=>go(n)} save={(s,text)=>{if(loaded)void book.quickSave(emptyNote(p.id,s,color,text));else notify('请等待批注加载完成。')}}/>
    </div>
    {tab==='研读'&&<ReadingRoom paper={p} page={page} selection={selection} go={readAt}/>}
    {tab==='批注'&&<NotesPane shelf={shelf} paper={p} onAdd={addNote} onSelect={chooseNote}
      onLocate={note=>go(note.page,note.rects[0])} input={noteInput}/>}
    {tab==='目录'&&<div className="bodyPane toc">
      {guide&&<div className="readingGuide"><b>建议精读</b>{guide.jumps?.map(j=><button key={j.page+j.comment} className={page===j.page?'here':''} onClick={()=>go(j.page)}><strong>P{j.page}</strong><span>{j.comment}</span></button>)}<details><summary>收录依据与来源</summary><p>{guide.provenance}</p><button className="link" onClick={()=>call('link',{url:guide.url})}>{guide.edition||'查看来源'}<ArrowUpRight/></button></details></div>}
      <div className="reader-toc-title">
        {outline.length?<><FolderTree/>原文目录</>:<><BookOpenText/>按页浏览</>}
        <small>{outline.length?outline.length+' 项':pages+' 页'}</small>
      </div>
      {outline.length?outline.map((item,i)=><button key={i} style={{paddingLeft:12+Math.min(item.depth,5)*14}} onClick={()=>go(item.page)}
      data-level={item.depth} aria-current={i===currentSection?'page':undefined}
      className={i===currentSection?'on':''}><span>{item.title}</span><small>{item.page}</small></button>):<>
       <p className="hint">这份 PDF 没有内置目录，按页跳转。</p><div className="pageGrid">{Array.from({length:Math.min(pages,1500)},(_,i)=><button key={i} className={page===i+1?'on':''} onClick={()=>go(i+1)}>{i+1}</button>)}</div></>}
    </div>}
   </aside>
  </div>
  </div>
   {mind&&<div className="mindWrap" role="region" aria-label="导图视图" ref={mapPanel} tabIndex={-1}><MindMap cache={research} paper={p} pages={pages} currentPage={page} notes={notes} outline={outline} getText={getText} close={()=>map(false)} goTo={(n,note,text)=>{map(false);if(note)chooseNote(note);else readAt(n,text)}}/></div>}
  </div>
 </div>
}
