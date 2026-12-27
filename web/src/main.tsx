import {Component,type ReactNode,memo,useLayoutEffect,useMemo,useEffect,useRef,useState} from 'react'
import {observeAmbientMotion} from './ambient'
import {AppearanceProvider,type Mode} from './Appearance'
import {createRoot} from 'react-dom/client'
import {CheckCircle2,FileUp,Loader2,X} from 'lucide-react'
import type {Collection,ImportEntry,ImportResult,Library,Paper} from './types'
import {call,defaults,explain,notify,start,useEvent,useStable,type Info,type Patch} from './bridge'
import {parseInWorker} from './exchange/client'
import {Bookcase} from './Bookcase'
import {Desk,lab,type Overview,type ReviewPanel,type Study,type Trail} from './lab/types'
import {useWorkspace} from './lab/useWorkspace'
import {continueReading} from './lab/readingOrder'
import {panelScreen} from './screens'
import {readerScreen,prepareReader,beginReading,deskScreen,graphScreen} from './screens'
import type {Material} from './writing/document'
import {prepareRecentDraft} from './writing/recent'
import {saveBeforeClose} from './writing/closing'
import {Dialogs,type Overlay} from './Dialogs'
import {Button,useWindowDrag} from './ui'
import {Reading,readData,type Edge,type Catalog} from './catalog'
import './app.css'
import './themes.css'
import './shelf.css'
function enableKeyboardFocus(event:KeyboardEvent){
 if(event.key!=='Tab')return
 document.documentElement.dataset.tabbed='true'
 window.removeEventListener('keydown',enableKeyboardFocus,true)
}
window.addEventListener('keydown',enableKeyboardFocus,true)
const Shelves=memo(Bookcase,(a,b)=>(a.hidden&&b.hidden&&a.section===b.section)||Object.keys(a).every(k=>Object.is(a[k as keyof typeof a],b[k as keyof typeof b])))
const Reader=memo(readerScreen.View),LabPanels=panelScreen.View

export type ImportOp='sample'|'externalPdf'|'externalBib'|'importPdf'|'importFolder'|'openBib'|'drop'|'addBatch'
type Opening={scene:{library:Library;focus:Overview[];catalog:string;edges:string};info:Info}
interface Activation {other?:string;otherPage?:number;kind:'compare'|'resource'|'resumePaper'|'resumeDraft'|'trail'|'project'|'home'|'record'|'draft'|'library'|'writing'|'graph'|'paper'|'collection'|'pdf'|'bib'|'zotero'|'tex';idValue:string;page:number;section?:string;tex?:boolean;project?:string}
export interface OpenPaper {id:string;highlight?:string;project?:string;resume?:number;study?:Study;restore?:ReviewPanel;page?:number;query?:string;note?:string}
type ImportReport={results:ImportResult[];errors:string[];stopped:boolean}

// Keep a failed PDF, graph or dialog from stranding the user in a blank window.
class ScreenGuard extends Component<{children:ReactNode;reset:()=>void},{failed:boolean}> {
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){
   if(!this.state.failed)return this.props.children
   return <div className="boot"><span>此视图未能打开</span>
    <button className="primary" onClick={()=>{this.props.reset();this.setState({failed:false})}}>返回文献库</button>
    <button className="secondary" onClick={()=>void call('window',{action:'close'})}>关闭窗口</button>
   </div>
 }
}

function App(){
 useEffect(observeAmbientMotion,[])
 useWindowDrag()
 const [lib,setLib]=useState<Library>({papers:[],collections:[],settings:{}})
 const [info,setInfo]=useState<Info>({root:'',maximized:false,keyAvailable:false,version:''})
 const [overlay,setOverlay]=useState<Overlay|null>(null)
 const [reader,enter]=useState<OpenPaper|null>(null)
 const [message,show]=useState('')
 const [busy,setBusy]=useState('')
 const [drag,setDrag]=useState(false)
 const [fatal,setFatal]=useState('')
 const [section,choose]=useState('all')
 const [clip,carry]=useState<Material>()
 const [requests,enqueue]=useState<Activation[]>([]),[handling,lock]=useState(false)
 const [routeVersion,jump]=useState(0)
 useEvent<Activation>('activation',e=>enqueue(q=>[...q,e]))
 const [catalog,updateCatalog]=useState<Catalog>({})
 const [initialEdges,seedEdges]=useState<Edge[]>()
 const [graphId,showGraph]=useState('')
 const [revision,setRevision]=useState(0)
 const reloading=useRef(0)
 const task=useRef(''), toast=useRef(0), indexing=useRef(0), generation=useRef(0)
 const mode:Mode=lib.settings.theme==='light'?'light':'dark'
 const prefs=useMemo(()=>({...defaults,...lib.settings,theme:mode}),[lib.settings,mode])
 const reading=useMemo(()=>({catalog,initialEdges,graph:(p:Paper)=>{showGraph(p.id);choose('relations');enter(null)}}),[catalog,initialEdges])
 useEffect(()=>{if(section!=='home'||revision>0)seedEdges(undefined)},[section,revision])
 const paper=reader?lib.papers.find(p=>p.id===reader.id):undefined
 const collection=lib.collections.find(c=>c.id===section)
 const reload=useStable(async()=>{
    const id=++generation.current;reloading.current=id
    const data=await call<Library>('library')
    if(id===generation.current)setLib(data)
    else if(id===reloading.current)void reload()
    return data
 })
 useEffect(()=>{
    if(!info.root)return
    void call('ready').then(ms=>{if(typeof ms==='object')document.documentElement.dataset.startup=JSON.stringify(ms)})
    // The writing code is local and small. Resolve it before the user's
    // first click, while PDF parsing and data access remain demand driven.
    deskScreen.prepare()
    prepareRecentDraft()
    const ticket=requestIdleCallback(prepareReader,{timeout:900})
    const views=requestIdleCallback(graphScreen.prepare,{timeout:1300})
    return ()=>{cancelIdleCallback(ticket);cancelIdleCallback(views)}
 },[info.root])
 const recheck=useStable(async()=>{const data=await call<Info>('info');setInfo(data);return data})
 useEffect(()=>{
    void call<Opening>('opening').then(({scene,info})=>{
      prime(scene.library,scene.focus)
      if(scene.library.projects?.length){
        choose('home')
        try{const edges=JSON.parse(scene.edges||'[]');if(Array.isArray(edges))seedEdges(edges)}catch{}
      }
      try{const c=JSON.parse(scene.catalog||'{}');if(c&&typeof c==='object'&&!Array.isArray(c))updateCatalog(c)}catch{}
      setLib(scene.library);setInfo(info)
    }).catch(e=>{setFatal(explain(e));void call('ready')})
 },[])
 useLayoutEffect(()=>{document.documentElement.dataset.theme=prefs.theme;document.documentElement.dataset.density=prefs.density;document.documentElement.dataset.motion=prefs.motion},[prefs.theme,prefs.density,prefs.motion])
 useEvent('closing',async()=>{
    try {
      await saveBeforeClose()
      if(reader)await import('./useNoteDrafts').then(m=>m.flushDrafts())
      void call('finishClose')
    } catch(e){notify('未能保存，已保持窗口打开。'+explain(e));void call('finishClose',{veto:true})}
 })
 useEvent<{message:string}>('notice',e=>{show(e.message);clearTimeout(toast.current);toast.current=window.setTimeout(()=>show(''),3800)})
 useEvent('releasePreviews',()=>window.dispatchEvent(new Event('paperlume:trim')))
 useEvent('indexed',()=>{clearTimeout(indexing.current);indexing.current=window.setTimeout(()=>void reload(),130)})
 useEvent<{job:string;done:number;total:number}>('progress',e=>{if(task.current===e.job)setBusy('导入中  '+e.done+' / '+e.total)})
 const patch:Patch=useStable(async(id,patch,project)=>{
    const fresh=await call<Paper>('update',{id,patch,project})
    ++generation.current
    setLib(prev=>{
      const bookmarks=project&&(patch.page||patch.openedAt)?
        (prev.bookmarks||[]).filter(b=>b.paper!==id||b.project!==project)
          .concat({project,paper:id,page:fresh.page,opened:fresh.openedAt}):prev.bookmarks
      return {...prev,bookmarks,papers:prev.papers.map(p=>p.id===id?fresh:p)}
    })
    return fresh
 })
 const setPref=useStable(async(key:string,value:string)=>{
   ++generation.current
   setLib(prev=>({...prev,settings:{...prev.settings,[key]:value}}))
   await call('setting',{key,value})
 })
 const open=useStable((p:Paper,page?:number,query?:string,note?:string,study?:Study,restore?:ReviewPanel,workspace:boolean|string=false,highlight?:string)=>{
    if(p.deletedAt)return
    if(!p.hasPdf){setOverlay({kind:'edit',paper:p});return}
    const scoped=workspace||section==='home'||section==='relations'||section==='writing'
    const local=scoped?desk.projectPapers.find(t=>t.id===p.id):undefined
    const project=study?.trail.route.project||(typeof workspace==='string'?workspace:local?desk.active?.id:undefined)
    const resume=local?.page||p.page||1
    const start=Math.min(p.pages||page||resume,page||resume)
    if(reader?.id!==p.id)beginReading(p.id,start)
    enter({id:p.id,page,query,note,highlight,study,restore,project,resume})
    void patch(p.id,{openedAt:new Date().toISOString(),page:start,status:p.status==='unread'?'reading':p.status},project)
      .catch(()=>notify('已打开论文，最近阅读位置暂时未保存。'))
 })
 const sync=useStable(async()=>{
   const [,index]=await Promise.all([reload(),readData<Catalog>('graph.catalog',{})])
   updateCatalog(index)
   setRevision(n=>n+1)
 })
 const switchScene=useStable((target:string)=>{
    if(reader)void import('./useNoteDrafts').then(m=>m.flushDrafts())
    enter(null);choose(target)
 })
 const {desk,panel,prime}=useWorkspace({library:lib,open:(p,page,study,restore,hit)=>{if(reader)jump(v=>v+1);open(p,page,undefined,hit?.note,study,restore,true,hit?.highlight)},reload,choose:switchScene,carry,setPref,onSync:sync,settings:()=>setOverlay({kind:'settings'})})
 const runImport=useStable(async(op:ImportOp,extra:Record<string,unknown>={},files?:File[])=>{
    if(task.current)return
    const job=start<any>(op,{collection:op.startsWith('external')?undefined:collection?.name,...extra},files)
    task.current=job.id
    setBusy(op==='openBib'?'正在解析书目…':'准备导入…')
    try{
      const r=await job.promise
      if(!r)return
      if(op==='openBib'||op==='externalBib'){
        const entries=await parseInWorker(r.text,r.filename)
        if(!entries.length)throw Error('未找到可导入的文献条目。')
        setOverlay({kind:'preview',entries,ticket:r.ticket,filename:r.filename})
        return
      }
      const {results,errors,stopped}=r as ImportReport
      const latest=await reload()
      const duplicate=results.filter(it=>it.duplicate).length
      const warnings=results.filter(it=>it.warning).map(it=>it.title+' · '+it.warning)
      const summary=(stopped?'已停止。':'')+'新增 '+(results.length-duplicate)+' 篇'+(duplicate?'，复用 '+duplicate+' 篇':'')
      if(errors.length||warnings.length)setOverlay({kind:'report',summary,errors:[...errors,...warnings]})
      else if(op!=='sample')notify(summary)
      if(results.length){
         if(!collection&& !extra.attachTo)choose('all')
         if(op==='sample'||op==='externalPdf'||extra.attachTo){
           const p=latest.papers.find(p=>p.id===results[0].id)
           if(p){if(op==='externalPdf')jump(n=>n+1);open(p)}
         }
      }
    }catch(e){setOverlay({kind:'report',summary:'导入未完成',errors:[explain(e)]})}
    finally{task.current='';setBusy('')}
 })
 const handle=useStable(async(item:Activation)=>{
   const {kind,idValue:id,page}=item
   if(reader)await import('./useNoteDrafts').then(m=>m.flushDrafts())
   await saveBeforeClose()
   if(kind==='tex'){
     const source=await call<{title:string;text:string}>('externalTex',{ticket:id})
     desk.show({view:'importTex',source});return
   }
   if(kind==='pdf'||kind==='bib'){
     await runImport(kind==='pdf'?'externalPdf':'externalBib',{ticket:id})
     return
   }
   if(kind==='resource'){
     const paper=await lab<string>('resourcePaper',{id})
     if(item.project){
       const scopes=await lab<string[]>('membership',{paper})
       if(!scopes.includes(item.project)){notify('此资料已不在对应项目里。');return}
       await desk.activate(item.project)
     }
     desk.show({view:'resources',paper,id})
     return
   }
   if(kind==='resumePaper'){
     const next=continueReading(desk.active?desk.projectPapers:lib.papers.filter(p=>!p.deletedAt))
     if(next)open(next)
     else{choose('all');notify('从书库导入 PDF 就可以开始阅读。')}
     return
   }
   if(kind==='resumeDraft'){
     const target=desk.overview?.drafts[0]
     if(target||!desk.active)desk.write(target?.id)
     else desk.show({view:'newDraft'})
     return
   }
   if(kind==='trail'||kind==='home'||kind==='project'||kind==='record'||kind==='draft'){
     const project=kind==='home'?'':kind==='project'?id:await lab<string>('locate',{id,type:kind})
     if(project&&!lib.projects?.some(p=>p.id===project)){notify('本机没有该科研项目。');return}
     if(project)await desk.activate(project)
     enter(null)
     if(kind==='draft'){desk.write(id,item.section||undefined,item.tex);return}
     choose('home')
     if(kind==='trail'&&page){
       const trail=await lab<Trail>('trails',{id,project})
       const step=trail.steps.find(s=>s.position===page&&s.available)
       const p=lib.papers.find(p=>p.id===step?.paper&&!p.deletedAt&&p.hasPdf)
       if(p&&step&&!trail.route.archived){
         desk.show();jump(n=>n+1);open(p,step.page,undefined,undefined,{trail,position:page})
         return
       }
       notify('该位置暂不能打开，请核对精读路线。')
     }
     if(kind==='trail'||kind==='record')desk.show({view:kind,id})
     else desk.show()
     return
   }
   if(kind==='compare'&&item.project&&item.other){
     const pair={left:id,right:item.other,leftPage:page,rightPage:item.otherPage}
     await lab('compare',{project:item.project,...pair})
     await desk.activate(item.project)
     enter(null);choose('home')
     desk.show({view:'compare',...pair})
     return
   }
   if(kind==='paper'){
     const p=lib.papers.find(p=>p.id===id&&!p.deletedAt)
     if(!p){notify('本机书库中找不到这篇文献。');return}
     if(item.project){
       const scopes=await lab<string[]>('membership',{paper:id})
       if(!scopes.includes(item.project)){notify('此论文已不在链接指定的项目里。');return}
       await desk.activate(item.project)
     }
     jump(n=>n+1);open(p,page>0?Math.min(page,p.pages||page):undefined,undefined,undefined,undefined,undefined,item.project||false);return
   }
   if(kind==='collection'&&!lib.collections.some(c=>c.id===id)){notify('未找到此分类。');return}
   if(kind==='zotero'){setOverlay({kind:'zotero',papers:[]});return}
   enter(null);choose(kind==='collection'?id:kind==='graph'?'relations':kind==='writing'?'writing':'all')
 })
 useEffect(()=>{
   if(!requests.length||!info.root||handling||busy||overlay||panel)return
   let live=true
   const observer=new MutationObserver(check)
   function check(){
     if(!live||document.querySelector('dialog[open]'))return
     live=false;observer.disconnect()
     lock(true);enqueue(q=>q.slice(1))
     void handle(requests[0]).catch(e=>notify(explain(e))).finally(()=>lock(false))
   }
   observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']})
   check()
   return ()=>{live=false;observer.disconnect()}
 },[requests,info.root,handling,busy,overlay,handle,panel])
 const key=useStable((e:KeyboardEvent)=>{
   if(document.querySelector('dialog[open]'))return
   if(overlay||panel)return
   if(e.isComposing||e.defaultPrevented)return
   if(e.ctrlKey&&e.key.toLowerCase()==='k'&&(e.shiftKey||reader||['home','relations','writing'].includes(section))){
      e.preventDefault()
      const field=document.activeElement
      const selected=(field instanceof HTMLTextAreaElement?field.value.slice(field.selectionStart,field.selectionEnd):window.getSelection()?.toString()||'').trim()
      const term=selected.length<=140?selected.replace(/\s+/g,' '):''
      desk.show({view:'search',term})
   }
   if(e.altKey&&(e.key==='Home'||e.key.toLowerCase()==='h')&&!reader){e.preventDefault();choose('home')}
   if(e.ctrlKey&&e.key.toLowerCase()==='j'&&!reader){e.preventDefault();choose('writing')}
   if(e.ctrlKey&&e.key.toLowerCase()==='o'&&!reader){e.preventDefault();void runImport('importPdf')}
   if(e.ctrlKey&&e.key===','){e.preventDefault();setOverlay({kind:'settings'})}
 })
 useEffect(()=>{window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)},[key])
 const clearClip=useStable(()=>carry(undefined))
 const sendSelection=useStable((item:Material)=>{carry(item);choose('writing');enter(null);setRevision(n=>n+1)})
 const returnFromPaper=useStable(()=>{
   enter(null);setRevision(v=>v+1)
   if(reader?.restore)desk.show(reader.restore)
 })
 if(fatal)return <div className="boot">{fatal}<Button label="关闭" onClick={()=>call('window',{action:'close'})}><X/></Button></div>
 if(!info.root)return <div className="boot"><img src="/mark.svg" alt=""/>PaperLume</div>
 return <ScreenGuard reset={()=>{enter(null);setOverlay(null);choose('all');setDrag(false);setRevision(x=>x+1)}}><AppearanceProvider mode={mode} change={setPref}><Reading.Provider value={reading}><Desk.Provider value={desk}><div className="app" onDragOver={e=>{e.preventDefault();if(!paper&&!overlay&&e.dataTransfer.types.includes('Files'))setDrag(true)}} onDragLeave={e=>{if(!e.relatedTarget)setDrag(false)}} onDrop={e=>{
   e.preventDefault();setDrag(false)
   const files=Array.from(e.dataTransfer.files)
   if(overlay||panel||!files.length)return
   if(files.some(f=>/\.tex$/i.test(f.name))){
      if(files.length!==1){notify('请单独拖入一个 .tex 文件。');return}
      void start<{title:string;text:string}>('dropTex',{},files).promise.then(source=>desk.show({view:'importTex',source})).catch(e=>notify(explain(e)))
   }else if(!reader)void runImport('drop',{},files)
 }}>
   <div style={{display:paper?'none':'contents'}}><Shelves clip={clip} tookClip={clearClip} graphId={graphId} showGraph={showGraph} library={lib} info={info} section={section} choose={choose} open={open} patch={patch} show={setOverlay}
     runImport={runImport} refresh={reload} hidden={!!paper||!!overlay} prefs={prefs} setPref={setPref} revision={revision}/></div>
   {paper&&reader&&<Reader origin={reader.restore?'协作记录':section==='home'?'科研工作台':section==='writing'?'写作台':section==='relations'?'文献关系':undefined} key={paper.id+'-'+routeVersion} paper={paper} extract={sendSelection} route={reader} info={info} prefs={prefs} patch={patch} show={setOverlay} setPref={setPref}
       back={returnFromPaper}/>}
   {panel&&<LabPanels panel={panel} papers={lib.papers} info={info} prefs={prefs}/>}
   {overlay&&<Dialogs key={overlay.kind} data={overlay} info={info} prefs={prefs} setPref={setPref} collections={lib.collections} patch={patch}
     close={()=>setOverlay(null)} choose={choose} refresh={reload} recheck={recheck} runImport={runImport}/>}
   {drag&&<div className="drop"><FileUp size={42}/>松开鼠标，导入论文或 LaTeX 手稿</div>}
   {busy&&<div className="toast progress"><Loader2 className="spin"/>{busy}<button onClick={()=>call('cancel',{job:task.current})}>停止</button></div>}
   {message&&<div className="toast" role="status"><CheckCircle2/>{message}<Button label="知道了" onClick={()=>show('')}><X/></Button></div>}
 </div></Desk.Provider></Reading.Provider></AppearanceProvider></ScreenGuard>
}
createRoot(document.getElementById('root')!).render(<App/>)
