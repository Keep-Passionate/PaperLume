import {type RefObject,memo,useContext,useDeferredValue,useEffect,useMemo,useRef,useState} from 'react'
import {ListChecks,Columns2,LocateFixed,ImagePlus,ArrowDownToLine,ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,Braces,Check,ChevronDown,ChevronLeft,ChevronRight,CircleAlert,ClipboardCopy,Code2,Copy,Download,ExternalLink,FileCode2,FileText,FileUp,FolderOpen,HelpCircle,LibraryBig,Loader2,Maximize2,Minimize2,Minus,MoreHorizontal,PenLine,Play,Plus,RefreshCw,RotateCcw,Search,Square,Table2,X,ZoomIn,ZoomOut} from 'lucide-react'
import {Reading} from '../catalog'
import {Button,Menu,Modal} from '../ui'
import {call,copy,explain,notify,start,useStable,useEvent} from '../bridge'
import {PdfView,type PdfHandle} from '../pdf/PdfView'
import {useDesk} from '../lab/types'
import type {Paper} from '../types'
import type {Draft,LocalRef,Section} from '../writing/document'
import type {Editor} from '../writing/useManuscript'
import {Live} from './Live'
import {SourceLinks} from './SourceLinks'
import {Suggest} from './Suggest'
import type {Prefix,Completion} from './complete'
import {InsertFigure} from './InsertFigure'
import {AddBib} from './AddBib'
import {citeInText,typeset,originOf,references,type ArticleText} from './article'
import {Checks} from './ManuscriptChecks'
import {proofTarget,sourceTarget,type Spot,type Mark} from './proof'
import './tex.css'

type Status={spots?:Spot[];issues?:{line:number;label:string}[];ok:boolean;token:string;passes:number;ms:number;line:number;error:string;detail:string;warnings:string[];cached:boolean}
type Snapshot={result:Status;source:ArticleText}
type Props={d:Draft;editor:Editor;papers:Paper[];read:(id:string)=>void;active?:Section;hidden:boolean
 source:RefObject<HTMLTextAreaElement|null>;apply:(p:Prefix,it:Completion)=>void
 insert:(s:string,ref?:LocalRef)=>void;jump:(id:string,line:number)=>void;close:()=>void
}
const clear=()=>{}
const noNotes:never[]=[]
const Proof=memo(function Proof({snapshot,here,locate,stale}:{snapshot:Snapshot;here:()=>Mark|undefined;locate:(line:number)=>void;stale:boolean}){
 const [at,page]=useState(1),[count,size]=useState(0),[zoom,scale]=useState<'width'|number>('width')
 const doc=useRef<PdfHandle>(null)
 const result=snapshot.result
 const [cue,point]=useState<Mark>()
 const indexed=!!result.spots?.length
 useEffect(()=>{
    if(!cue)return
    const timer=setTimeout(()=>point(undefined),3000)
    return ()=>clearTimeout(timer)
 },[cue])
 const show=useStable(()=>{
    const mark=here()
    if(mark){doc.current?.goTo(mark.page,mark.rects[0]);point(mark)}
 })
 useEffect(()=>{
   if(!indexed||stale)return
   const hotkey=(e:KeyboardEvent)=>{
      if(e.key==='F4'&&!e.altKey&&!e.isComposing&&!document.querySelector('dialog[open]')&&document.activeElement?.closest('.writer, .writingDesk, .typePanel, textarea')){
         e.preventDefault();show()
      }
   }
   window.addEventListener('keydown',hotkey)
   return ()=>window.removeEventListener('keydown',hotkey)
 },[show,indexed,stale])
 return <div className="typeProof" onClickCapture={e=>{
    if(!e.ctrlKey||e.button!==0||!result.spots)return
    const sheet=(e.target as HTMLElement).closest<HTMLElement>('.pl-sheet')
    if(!sheet)return
    const b=sheet.getBoundingClientRect()
    const line=proofTarget(snapshot.source.origins,result.spots,Number(sheet.dataset.page),(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height)
    e.preventDefault();e.stopPropagation()
    if(line){
      const pos=originOf(snapshot.source.origins,line)
      if(pos&&!stale)point(sourceTarget(snapshot.source.origins,result.spots,pos.id,pos.row))
      locate(line)
    }
    else notify('这里没有对应的正文行。请按住 Ctrl 点击文字。')
 }}>
  <PdfView ref={doc} cue={stale?undefined:cue} notes={noNotes} initialPage={1}
   url={'https://proof.paperlume.invalid/'+result.token+'.pdf'} zoom={zoom}
   onPage={page} onReady={info=>size(info.pages)} onSelect={clear} onNote={clear}
   onError={notify} onScan={clear} onZoom={scale}/>
  <div className="typeLegend">
    <Button label="上一页排版稿" disabled={at<=1} onClick={()=>doc.current?.goTo(at-1)}><ChevronLeft/></Button>
    <span>{at} / {count||'…'}</span>
    <Button label="下一页排版稿" disabled={at>=count} onClick={()=>doc.current?.goTo(at+1)}><ChevronRight/></Button>
    {indexed&&<button aria-label="定位光标所在行" className="mapSource" title="F4 在 PDF 中定位光标所在行。按 Ctrl 点击 PDF 正文可回到源码。" disabled={stale} onClick={show}><LocateFixed/><span>定位</span></button>}
    <div className="space"/><span className="passTiming">{result.cached?'缓存':result.passes+' 遍 · '+(result.ms/1000).toFixed(1)+' s'}</span>
    <Button label="缩小排版稿" onClick={()=>scale(Math.max(.35,(zoom==='width'?.75:zoom)-.13))}><Minus/></Button>
    <button className="proofZoom" title="适应宽度" onClick={()=>scale('width')}>{zoom==='width'?'适宽':Math.round(zoom*100)+'%'}</button>
    <Button label="放大排版稿" onClick={()=>scale(Math.min(3,(zoom==='width'?.75:zoom)+.13))}><Plus/></Button>
  </div>
 </div>
})

function ReferenceList({refs,focus,pick,active,bib,papers,read}:{papers:Paper[];read:Props['read'];bib:()=>void;refs:ReturnType<typeof references>;focus:string|null;pick:(r:LocalRef)=>void;active:boolean}){
 const workspace=useDesk()
 const [q,filter]=useState(focus||'')
 const [mode,used]=useState<'project'|'all'|'used'>(workspace.active&&focus===''?'project':'all')
 const [limit,more]=useState(40)
 const ids=useMemo(()=>new Set(workspace.projectPapers.map(p=>p.id)),[workspace.projectPapers])
 const local=useMemo(()=>new Set(papers.filter(p=>p.hasPdf).map(p=>p.id)),[papers])
 const list=mode==='used'?refs.order:Array.from(refs.slots.values()).filter(r=>mode==='all'||ids.has(r.paperId))
 const term=q.trim().toLowerCase()
 const shown=term?list.filter(r=>[r.key,r.title,r.authors,r.doi,r.year].join(' ').toLowerCase().includes(term)):list
 return <div className="typeLibrary">
   <div className="typeFind"><Search/><input autoFocus value={q} aria-label="查找引用" placeholder="标题、作者、DOI 或引用键" onChange={e=>{filter(e.target.value);more(40)}}/>
     {q&&<Button label="清除检索" onClick={()=>filter('')}><X/></Button>}</div>
   <div className="typeFilters">
    {workspace.active&&<button aria-pressed={mode==='project'} onClick={()=>used('project')}>本项目</button>}
    <button aria-pressed={mode==='all'} onClick={()=>used('all')}>全部论文</button>
    <button aria-pressed={mode==='used'} onClick={()=>used('used')}>已引用 {refs.order.length}</button>
    <div className="space"/><button onClick={bib} title="附加 BibTeX 题录">＋ .bib</button>
   </div>
   {!!refs.missing.length&&<p className="typeWarning">待匹配的引用键　{refs.missing.join('、').slice(0,300)}</p>}
   {!shown.length&&<div className="typeIntro">没有匹配题录。可先到论文库导入。</div>}
   {shown.slice(0,limit).map(r=><div className="citeRow" key={r.key}>
    <header><code>{r.key}</code><div className="space"/><small>{[r.venue,r.year].filter(Boolean).join(' ')}</small></header>
    <h4>{r.title}</h4><small>{r.authors}</small>
    <footer>
     {local.has(r.paperId)&&<button onClick={()=>read(r.paperId)} title="保存稿件并打开库中原文"><BookOpen/>原文</button>}
     {r.url&&<button onClick={()=>call('link',{url:r.url})} title={r.url}><ExternalLink/>来源</button>}
     <button onClick={()=>copy('\\cite{'+r.key+'}')}><Copy/>复制键</button>
     <div className="space"/>
     <button className="insertCite" disabled={!active} onClick={()=>pick(r)}><Plus/>插入引用</button>
    </footer>
   </div>)}
   {shown.length>limit&&<button className="secondary" onClick={()=>more(limit+40)}>查看更多</button>}
 </div>
}
const templates=[
 ['行内公式','$x_i$'],['独立公式','\n\\[\n  \\mathcal{L}= -\\sum_{i=1}^{n} y_i \\log p_i\n\\]\n'],
 ['带编号公式','\n\\begin{equation}\\label{eq:score}\n  f(q,d)=\\frac{q^\\top d}{\\|q\\|\\,\\|d\\|}\n\\end{equation}\n'],
 ['多行对齐','\n\\begin{align*}\n  f(x) &= ax + b \\\\\n  f(0) &= b\n\\end{align*}\n'],
 ['三线表','\n\\begin{table}[ht]\n\\centering\n\\caption{实验结果}\n\\label{tab:results}\n\\begin{tabular}{lcc}\n\\toprule\n方法 & 指标一 & 指标二 \\\\\n\\midrule\n基线 & -- & -- \\\\\n本方法 & -- & -- \\\\\n\\bottomrule\n\\end{tabular}\n\\end{table}\n'],
 ['小节','\n\\subsection{小节标题}\n'],['项目列表','\n\\begin{itemize}\n  \\item 第一项\n  \\item 第二项\n\\end{itemize}\n']
] as const

export default function TexPane({d,editor,papers,active,hidden,insert,jump,close,source,apply,read}:Props){
 const {catalog}=useContext(Reading)
 const workspace=useDesk()
 const [mode,switchTo]=useState<'quick'|'proof'|'refs'|'checks'>('quick'),[help,guide]=useState(false)
 const [focus,target]=useState<string|null>('')
 const projectIndex=useMemo(()=>new Set(workspace.projectPapers.map(p=>p.id)),[workspace.projectPapers])
 const [picture,choosePicture]=useState<{id:string;section:string;file?:File;clipboard?:boolean}>()
 const receiveImage=useStable((event:ClipboardEvent)=>{
   if(!active||hidden||document.querySelector('dialog[open]')||event.defaultPrevented)return
   if(!(event.target instanceof HTMLTextAreaElement)||!event.target.matches('.deskText'))return
   const data=event.clipboardData
   if(!data||data.files.length!==1||data.getData('text/plain'))return
   const file=data.files[0]
   if(file.type!=='image/png'&&file.type!=='image/jpeg')return
   event.preventDefault()
   choosePicture({id:d.id,section:active.id,file,clipboard:true})
 })
 useEffect(()=>{
    document.addEventListener('paste',receiveImage)
    return ()=>document.removeEventListener('paste',receiveImage)
 },[receiveImage])
 const showingPicture=picture&&active&&d.id===picture.id&&active.id===picture.section
 useEffect(()=>{if(picture&&!showingPicture)choosePicture(undefined)},[showingPicture,picture])
 const [bib,addBib]=useState<{title:string;text:string}>()
 const [proof,preview]=useState<Snapshot>(),[error,fail]=useState<Snapshot>()
 const [engine,detected]=useState<boolean>(),[pass,running]=useState(0)
 const task=useRef<ReturnType<typeof start<Status>>|undefined>(undefined)
 const mounted=useRef(true)
 const deferred=useDeferredValue(d)
 const refs=useMemo(()=>references(deferred,papers,catalog),[deferred.sections,deferred.localRefs,deferred.citations,deferred.bibOrder,papers,catalog])
 const [outdated,mark]=useState(false)
 const layout=d.texLayout==='double'?'double':'single'
 const stale=outdated||proof?.source.layout!==layout
 useEffect(()=>{
   if(!proof)return
   const job=requestIdleCallback(()=>{mark(proof.source.body!==typeset(deferred,papers,catalog).body)},{timeout:720})
   return ()=>cancelIdleCallback(job)
 },[proof,deferred.title,deferred.byline,deferred.bibOrder,deferred.sections,deferred.citations,deferred.localRefs,papers,catalog])
 useEffect(()=>{
   mounted.current=true
   void call<{available:boolean}>('texInfo').then(v=>detected(v.available)).catch(()=>detected(false))
   return ()=>{mounted.current=false;void task.current?.cancel()}
 },[])
 useEvent<{job:string;pass:number}>('texPass',e=>{if(task.current?.id===e.job)running(e.pass)})
 const compile=useStable(async()=>{
   if(task.current)return
   fail(undefined)
   const source=typeset(d,papers,catalog)
   if(!source.origins.length){notify('请先在章节中写入正文。');return}
   const job=start<Status>('texCompile',{body:source.body,layout:source.layout})
   task.current=job
   running(-1)
   try{
     const result=await job.promise
     if(!mounted.current)return
     if(!result.ok){fail({result,source});return}
     preview({result,source});mark(false);switchTo('proof')
   }catch(e){if(mounted.current)notify(explain(e))}
   finally{if(task.current===job){task.current=undefined;if(mounted.current)running(0)}}
 })
 useEffect(()=>{
   if(hidden)return
   const run=(e:KeyboardEvent)=>{
     if(document.querySelector('dialog[open]')||e.isComposing)return
     if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='b'){e.preventDefault();void compile()}
   }
   window.addEventListener('keydown',run)
   return ()=>window.removeEventListener('keydown',run)
 },[hidden,compile])
 function lookup(key=''){target(key);switchTo('refs')}
 async function save(format:'pdf'|'tex'|'zip'|'bib'){
   const src=typeset(d,papers,catalog)
   if(format==='bib'&&!src.bib){notify('当前稿件还没有可导出的已匹配引用。');return}
   if(format==='pdf'&&(src.body!==proof?.source.body||src.layout!==proof.source.layout)){notify('正文或版式已变化，请先重新编译。');mark(true);return}
   if(format==='tex'&&src.body.includes('\\includegraphics'))notify('单个 .tex 只含源码。如需插图，请同时导出源码包。')
   if(await call('texSave',format==='pdf'?{format,token:proof!.result.token}:{format,layout:src.layout,body:src.body,bib:src.bib}))notify('已保存 '+format.toUpperCase())
 }
 async function loadFile(){
   const selected=await call<{title:string;text:string}|null>('texOpen')
   if(selected)workspace.show({view:'importTex',source:selected})
 }
 async function openBib(){
   const selected=await call<{title:string;text:string}|null>('bibOpen')
   if(selected)addBib(selected)
 }
 async function attachBib(items:LocalRef[]){
   editor.edit({localRefs:[...(d.localRefs||[]),...items]},'附加题录前')
   await editor.flush()
   addBib(undefined);target(null);switchTo('refs')
   notify('已附加 '+items.length+' 条题录，可按原引用键使用。')
 }
 const location=error?originOf(error.source.origins,error.result.line):null
 const pick=useStable((r:LocalRef)=>{insert('\\cite{'+r.key+'}',r);switchTo('quick')})
 const scroll=useStable(jump)
 const matchProof=useStable(()=>{
    if(!proof||stale||typeset(d,papers,catalog).body!==proof.source.body){
      notify('正文或版式已修改。重新编译后即可定位。')
      return false
    }
    return true
 })
 const here=useStable(()=>{
    if(!proof||!matchProof())return
    const field=source.current
    if(!field||!active){notify('请先在左侧章节的正文中放置光标。');return}
    const mark=sourceTarget(proof.source.origins,proof.result.spots||[],active.id,field.value.slice(0,field.selectionStart).split('\n').length)
    if(!mark)notify('这行没有可定位的 PDF 正文。请试试附近的段落。')
    return mark
 })
 const locate=useStable((line:number)=>{
   if(!proof||!matchProof())return
   const pos=originOf(proof.source.origins,line)
   if(pos)scroll(pos.id,pos.row)
 })

 return <aside className="typePanel" onDragOver={e=>{
   if(active&&!hidden&&e.dataTransfer.types.includes('Files')&&Array.from(e.dataTransfer.items).some(f=>f.type==='image/png'||f.type==='image/jpeg')){
      e.stopPropagation();e.preventDefault()
   }
 }} onDrop={e=>{
   const files=e.dataTransfer.files
   if(!active||hidden||files.length!==1||!/\.(png|jpe?g)$/i.test(files[0].name))return
   e.stopPropagation();e.preventDefault();choosePicture({id:d.id,section:active.id,file:files[0]})
 }}>
  {!hidden&&active&&<SourceLinks key={'ink:'+active.id} text={active.text} sections={d.sections} slots={refs.slots} source={source} lookup={lookup} jump={scroll}/>}
  {!hidden&&active&&<Suggest key={active.id} section={active.id} source={source} apply={apply} sections={d.sections} slots={()=>refs.slots} project={projectIndex}/>}
  <header className="typeToolbar">
   <div className="typeFilters">
    <button aria-pressed={mode==='quick'} onClick={()=>switchTo('quick')}>预览</button>
    <button aria-pressed={mode==='proof'} onClick={()=>switchTo('proof')}>PDF</button>
    <button aria-pressed={mode==='refs'} onClick={()=>lookup()}>引用</button>
    <button className="checkEntry" aria-label="整稿检查" title="检查引用、图表、公式和版心" aria-pressed={mode==='checks'} onClick={()=>switchTo('checks')}><ListChecks/><span>检查</span>
      {(!!refs.missing.length||!stale&&!!proof?.result.issues?.length)&&<i/>}
    </button>
   </div>
   <div className="space"/>
   {pass?<button className="secondary typeRun" onClick={()=>task.current?.cancel()} title="停止编译"><Loader2 className="spin"/>{pass>0?'第 '+pass+' 遍':'准备中'}<Square/></button>:
   <button className="primary typeRun" onClick={compile} title="本机 XeLaTeX 排版 · Ctrl Shift B"><Play fill="currentColor"/>编译 PDF</button>}
   <Menu label="LaTeX 导入导出" trigger={<MoreHorizontal/>}>{()=> <>
    <button onClick={loadFile}><FileUp/>导入 .tex 为新稿</button>
    <button onClick={openBib}><BookOpen/>附加 .bib 题录</button>
    <button onClick={()=>guide(true)}><PenLine/>署名与排版帮助</button>
    <hr/>
    <button onClick={()=>save('pdf')} disabled={!proof||stale}><Download/>保存 PDF</button>
    <button onClick={()=>save('tex')}><FileCode2/>LaTeX 源码 .tex</button>
    <button onClick={()=>save('bib')}><BookOpen/>已引用题录 .bib</button>
    <button onClick={()=>save('zip')}><ArrowDownToLine/>打包源码和题录</button>
   </>}</Menu>
   <Button label="关闭排版面板" onClick={close}><X/></Button>
  </header>
  <div className="texSubbar">
   <Menu label="插入 LaTeX 模板" cls="texLink" align="left" trigger={<><Braces/>插入<ChevronDown/></>}>{()=> <>
    {templates.map(([name,value])=><button disabled={!active} key={name} onClick={()=>{insert(value);switchTo('quick')}}>{name}</button>)}
   </>}</Menu>
   <button className="texLink" disabled={!active} onClick={()=>{insert(templates[1][1]);switchTo('quick')}}><i>ƒx</i>公式</button>
   <button className="texLink" disabled={!active} onClick={()=>{insert(templates[4][1]);switchTo('quick')}}><Table2/>表格</button>
   <button className="texLink" disabled={!active} onClick={()=>active&&choosePicture({id:d.id,section:active.id})}><ImagePlus/>插图</button>
   <div className="space"/>
   <Menu label="论文版式" cls="texLink" trigger={<>{layout==='double'?<Columns2/>:<FileText/>}{layout==='double'?'双栏':'单栏'}<ChevronDown/></>}>{()=> <>
     {(['single','double'] as const).map(key=><button key={key} aria-pressed={layout===key} disabled={!!pass} onClick={()=>{
       if(layout!==key)editor.edit({texLayout:key},'更换版式前')
     }}>{key==='single'?<FileText/>:<Columns2/>}{key==='single'?'单栏 · 11 pt':'双栏 · 10 pt'}{layout===key&&<Check/>}</button>)}
     <hr/>
     <button onClick={()=>guide(true)}><HelpCircle/>{engine===false?'未检测到 XeLaTeX':'XeLaTeX 排版说明'}</button>
   </>}</Menu>
   {mode==='proof'&&proof&&<button className="texLink" onClick={()=>save('pdf')} disabled={stale}><Download/>保存</button>}
  </div>
  {error&&<div className="typeWarning" role="alert">
    <button onClick={()=>{
      if(location&&error.source.body===typeset(d,papers,catalog).body)jump(location.id,location.row)
      else if(location)notify('正文已经改变，请再次编译后定位。')
    }} className="typeError" disabled={!location}>
     <b>{location?location.name+' · 第 '+location.row+' 行 ↗':error.result.error}</b>
     <span>{error.result.detail}</span>
    </button><Button label="收起诊断" onClick={()=>fail(undefined)}><X/></Button></div>}
  {mode==='quick'?<Live source={source} key={active?.id||'brief'} title={d.title} author={d.byline||''} order={refs.order} numbers={refs.numbers}
    active={active} jump={scroll} lookup={lookup}/>:
   mode==='refs'?<ReferenceList papers={papers} read={read} key={focus} focus={focus} bib={openBib} active={!!active} refs={refs} pick={pick}/>:
   mode==='checks'?<Checks sections={deferred.sections} missing={refs.missing} jump={scroll} lookup={lookup} stale={stale}
      proof={proof?{origins:proof.source.origins,issues:proof.result.issues}:undefined} choose={()=>switchTo('proof')}/>:
   proof?<>{stale&&<p className="typeWarning">上次的 PDF 与当前正文或版式不同，请重新编译。</p>}
    {!stale&&!!proof.result.warnings.length&&<p className="typeWarning">{proof.result.warnings.join(' ')}
       <button className="texLink" onClick={()=>switchTo('checks')}>整稿检查</button></p>}
    <Proof key={proof.result.token} snapshot={proof} locate={locate} here={here} stale={stale||hidden}/></>:
    <div className="typeIntro"><FileText/><b>编译整篇稿件</b>
     <span>将合并已写章节和参考文献，在本机用 XeLaTeX 生成{layout==='double'?'双栏':'单栏'} PDF。</span>
     <button className="primary" disabled={!!pass} onClick={compile}>{pass?'本机排版中':'编译 PDF'}</button></div>}
  {help&&<Modal title="署名与 LaTeX 排版" close={()=>guide(false)}>
    <div className="wsForm texGuide">
     <label className="field">作者署名<input value={d.byline||''} maxLength={360} placeholder="匿名稿可留空" onChange={e=>editor.edit({byline:e.target.value})}/></label>
     <b>本节即时排版</b>
     <p>写在普通正文里，用 <code>$x_i$</code> 插入行内公式。另起一行用 <code>\[ … \]</code> 或 equation 环境写独立公式。点击预览段落可回到编辑行。</p>
     <p>在“引用”中选择文献，编辑器会插入 <code>{'\\cite{key}'}</code>。即时预览用于核对本节，最终编号和分页以编译稿为准。</p>
     <p>输入命令开头，或按 Ctrl + / 查看补全。用 ↑ ↓ 选择，按 Tab 或 Enter 插入。也可以在正文中粘贴截图。</p>
     <p>按住 Ctrl 点击引用键或交叉引用，或把光标放在键名上按 F12，查看文献或定位标签。近期版本的 WebView2 支持源码着色，缺少题录的键名会标红。</p>
     <b>整篇编译 · Ctrl Shift B</b>
     <p>本节预览采用连续单栏，方便逐句校对。可以为每份稿件选择单栏或双栏，编译稿与导出源码共用版式。双栏下可用 <code>figure*</code> 或 <code>table*</code> 跨栏，插图宽度跟随所在栏。</p>
     <p>使用本机 {engine?'已检测到的 ':''}XeLaTeX 和内置 article 模板。支持常用数学环境、三线表、章节与交叉引用。导入时只取正文和署名，暂不执行第三方模板、文件读取、自定义宏或外部命令。</p>
     <p>编译后，在正文放置光标按 F4 定位 PDF。按住 Ctrl 点击 PDF 正文可跳回相应的源码行。公式、浮动图表和多行段落的位置可能落在邻近行。</p>
     <p>用“插图”添加 PNG 或 JPEG，可调整宽度和填写图注。选择源码包可以同时导出图、正文和题录。单独保存 .tex 不包含图片。</p>
     <p>正文中需显示的百分号请写作 <code>\%</code>。导出源码包含可直接编译的 main.tex，有匹配引用时附带 references.bib。</p>
     <button className="primary" onClick={()=>guide(false)}>继续写作</button>
    </div>
  </Modal>}
  {showingPicture&&<InsertFigure file={picture.file} clipboard={picture.clipboard} text={d.sections.map(s=>s.text).join('\n')} close={()=>choosePicture(undefined)}
    insert={source=>{insert(source);choosePicture(undefined);switchTo('quick')}}/>}
  {bib&&<AddBib source={bib} d={d} slots={refs.slots} close={()=>addBib(undefined)} save={attachBib}/>}
 </aside>
}
