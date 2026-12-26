import {memo,useContext,useDeferredValue,useEffect,useMemo,useRef,useState} from 'react'
import {Archive,ArrowDown,ArrowLeft,ArrowRight,ArrowUp,BookOpen,BookOpenCheck,Check,ChevronDown,ChevronRight,Clock3,CloudOff,Copy,Download,Eye,Feather,FilePenLine,FilePlus2,FileText,Focus,GitBranch,GitCommitHorizontal,History,LayoutList,ListTree,Loader2,Maximize,Minimize,PanelLeft,PanelRight,PenLine,Plus,Quote,Save,ScrollText,ShieldCheck,Sparkles,Stamp,Trash2,Undo2,X} from 'lucide-react'
import {call,copy,explain,notify,start,useEvent,useStable,type Info} from '../bridge'
import type {Paper} from '../types'
import {Button,Menu,Modal,Select,WindowControls} from '../ui'
import {Coach,PreviewDialog,type Proposal,type Submission,type Running} from './Coach'
import {SourcePanel} from './Sources'
import {SelectionShelf} from './SelectionShelf'
import {References} from './References'
import {appliesTo,efforts,gist,newId,newSection,targetFor,uniqueId,withOutline,wordCount,type Article,type Draft,type Material,type ReadingResult,type Section,type Suggestion,type Task} from './document'
import {Reading} from '../catalog'
import {references,citeInText} from '../tex/article'
import {DraftDialog} from './DraftDialog'
import {useManuscript} from './useManuscript'
import {useDesk,lab,type DraftTarget} from '../lab/types'
import {House,MessagesSquare,SquareTerminal} from 'lucide-react'
import type {LocalRef} from './document'
import './writing.css'
import type {Prefix,Completion} from '../tex/complete'
import {restoreLine} from '../tex/caret'
import {texScreen,prepareTex} from '../screens'
const Typesetter=texScreen.View

// Updates replace sections immutably. Retain counts only while a section is
// alive, so a single keystroke never scans the other chapters of a long draft.
const counts=new WeakMap<Section,number>()
function countWords(s:Section){
 let n=counts.get(s)
 if(n===undefined){n=wordCount(s.text);counts.set(s,n)}
 return n
}
const ReferencePanel=memo(References)
const EvidencePanel=memo(SourcePanel)
interface Props{
 clip?:Material;tookClip:()=>void
 info:Info;papers:Paper[];hidden:boolean;rail:boolean;toggleRail:()=>void;settings:()=>void
 open:(p:Paper,page?:number,q?:string)=>void
}
type Tab='coach'|'paper'|'source'
type Dialog='drafts'|'versions'|'export'|'section'|'remove'|'bibliography'|'materials'
const fields=[
 ['question','研究问题','想解决什么具体问题，为什么值得研究？'],
 ['approach','思路与方法','你改变了哪一步？打算和谁、在什么条件下比较？'],
 ['evidence','已有证据','只写已核对的结果，也可以先留空。'],
 ['limits','研究边界','哪些假设、场景或结论还没验证？']
] as const

export default function WritingDesk({clip,tookClip,info,papers,open,hidden,rail,toggleRail,settings}:Props){
 const workspace=useDesk()
 const editor=useManuscript()
 const {doc:d,edit,state,error,loading,current,flush}=editor
 const [tex,setTex]=useState(false)
 const [tab,choose]=useState<Tab>('coach'),[mode,task]=useState<'sentence'|'paragraph'>('paragraph')
 const [panel,show]=useState<Dialog>(),[preview,ask]=useState<Proposal>(),[suggestion,confirm]=useState<Suggestion>()
 const {catalog}=useContext(Reading)
 const later=useDeferredValue(d)
 const shown=panel==='bibliography'||panel==='export'?d:later
 const refs=useMemo(()=>shown?references(shown,papers,catalog):null,[shown?.id,shown?.sections,shown?.localRefs,shown?.citations,shown?.bibOrder,papers,catalog])
 const [seenSources,visitSources]=useState(false),[seenExamples,visitExamples]=useState(false)
 const [previous,history]=useState(''),[job,run]=useState<Running>(),[failure,fail]=useState('')
 const [focused,focus]=useState(false),[toc,toggleToc]=useState(true),[tools,toggleTools]=useState(true)
 const [width,size]=useState(()=>Math.max(330,Math.min(560,Number(localStorage.getItem('writerWidth'))||390)))
 const [language,lang]=useState('normal')
 const [picked,mark]=useState(''),[sectionTitle,title]=useState(''),[sectionGoal,goal]=useState('')
 const range=useRef([0,0])
 const [chosenLength,lengthChanged]=useState(0),[removing,remove]=useState<Material>()
 function select(pair:number[]){
   const before=range.current
   range.current=pair
   const size=pair[1]-pair[0]
   if(size!==before[1]-before[0])lengthChanged(size)
 }
 const textarea=useRef<HTMLTextAreaElement>(null),pane=useRef<HTMLDivElement>(null),lastId=useRef(''),draftArea=useRef<HTMLDivElement>(null)
 const [small,narrow]=useState(false)
 const host=useRef<HTMLDivElement>(null)
 const seeking=useRef<DraftTarget|undefined>(undefined)
 useEffect(()=>{
   if(!workspace.pending)return
   seeking.current=workspace.pending.snippet?workspace.pending:undefined
   const value=!!workspace.pending.latex
   setTex(value);focus(false)
   if(value){toggleToc(false);toggleTools(true)}
 },[workspace.pending])
 const active=d?.sections.find(x=>x.id===d.active)
 const brief=!active
 const num=d?.sections.findIndex(x=>x.id===d.active)??-1
 const total=useMemo(()=>d?.sections.reduce((n,s)=>n+countWords(s),0)||0,[d?.sections])
 const activeJob=useRef<ReturnType<typeof start<ReadingResult>>|undefined>(undefined)
 const [outHidden,outlineHide]=useState(false)
 const previousDraftView=useRef(false),previousPaneView=useRef(false)

 useEffect(()=>{
   if(!host.current)return
   const observer=new ResizeObserver(entries=>{
     const w=entries[0].contentRect.width
     if(w){narrow(w<1040);outlineHide(w<1040)}
   })
   observer.observe(host.current);return ()=>observer.disconnect()
 },[!!d])
 useEffect(()=>{
   select([0,0])
   // New elements are already at the top. Avoid forcing synchronous layout
   // before the first paint of the manuscript and references.
   if(previousDraftView.current)draftArea.current?.scrollTo(0,0)
   previousDraftView.current=!!d
   if(small)outlineHide(true)
 },[d?.active,d?.id])
 useEffect(()=>{
   const target=seeking.current
   if(!target?.snippet||loading||workspace.pending||hidden)return
   if(!d||!active||d.id!==target.id||target.section!==active.id){seeking.current=undefined;return}
   const {query,revision,offset}=target.snippet
   const frame=requestAnimationFrame(()=>{
     if(seeking.current!==target)return
     seeking.current=undefined
     const el=textarea.current
     if(!el||current.current?.active!==target.section||current.current?.id!==target.id)return
     if(editor.revision.current!==revision||el.value.slice(offset,offset+query.length).toLowerCase()!==query.toLowerCase()){
       notify('稿件已更新，已打开章节。请重新检索后再选取原句。')
       return
     }
     el.focus({preventScroll:true});el.setSelectionRange(offset,offset+query.length)
     select([offset,offset+query.length]);restoreLine(el,offset)
   })
   return ()=>cancelAnimationFrame(frame)
 },[workspace.pending,loading,d?.id,active?.id,hidden,editor.revision])
 useEffect(()=>{
   if(previousPaneView.current)pane.current?.scrollTo(0,0)
   previousPaneView.current=!!d
 },[tab,previous,d?.id])
 useEffect(()=>{history('');fail('');choose('coach');show(undefined);ask(undefined)},[d?.id])
 useEvent<{job:string;count:number}>('writingProgress',e=>run(j=>e.job===j?.id?{...j,count:e.count}:j))
 useEffect(()=>()=>{void activeJob.current?.cancel()},[])
 const switchTo=(name:Tab)=>{setTex(false);if(name==='source')visitSources(true);if(name==='paper')visitExamples(true);choose(name);toggleTools(true);focus(false);if(small)outlineHide(true)}
 const change=(s:Section,delta:Partial<Section>,checkpoint='')=>edit(old=>({sections:old.sections.map(it=>it.id===s.id?{...it,...delta}:it)}),checkpoint)
 const navigate=(id:string)=>{edit({active:id});if(small)outlineHide(true)}
 const request=useStable((override?:Task)=>{
   if(!d||activeJob.current||panel||preview||suggestion)return
   const kind=override||(active?mode:'plan')
   const s=active||d.sections.find(s=>s.kind==='intro')||d.sections[0]
   const a=active?(textarea.current?.selectionStart??range.current[0]):0,b=active?(textarea.current?.selectionEnd??range.current[1]):0
   const target=kind==='plan'?targetFor({...s,text:''},0,0,kind):targetFor(s,a,b,kind)
   ask({draft:d,target,task:kind})
 })
 function toggleTex(){
   if(tex){setTex(false);return}
   setTex(true);focus(false);toggleToc(false);toggleTools(true)
   if(d&&brief)navigate(d.sections[0].id)
 }
 const keyboard=useStable((e:KeyboardEvent)=>{
   if(hidden||loading||!d||e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]'))return
   const k=e.key.toLowerCase()
   if(e.ctrlKey&&e.shiftKey&&k==='e'){e.preventDefault();void viewEvidence()}
   if(e.ctrlKey&&e.shiftKey&&k==='l'){e.preventDefault();toggleTex()}
   if(e.ctrlKey&&k==='s'){e.preventDefault();void flush().then(()=>notify('稿件已保存在本机')).catch(e=>notify(explain(e)))}
   if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();request()}
   if(e.ctrlKey&&e.shiftKey&&k==='f'){e.preventDefault();focus(v=>!v)}
   if(e.key==='Escape'){if(focused)focus(false);else if(small)outlineHide(true)}
 })
 useEffect(()=>{window.addEventListener('keydown',keyboard);return ()=>window.removeEventListener('keydown',keyboard)},[keyboard])
 async function submit(s:Submission){
   if(!d||activeJob.current)return
   ask(undefined);switchTo('coach');fail('');pane.current?.scrollTo(0,0)
   if(d.effort!==s.effort)edit({effort:s.effort})
   try{
    await flush()
    const op=start<ReadingResult>('writing',{id:d.id,input:s.input,effort:s.effort,include:s.materials.length>0,fresh:s.fresh})
    activeJob.current=op;run({id:op.id,at:Date.now(),effort:s.effort,count:-1,cancel:()=>void op.cancel()})
    const response=await op.promise
    if(current.current?.id!==d.id)return
    const entry:Suggestion={...response,id:newId(),at:new Date().toISOString(),task:s.task,target:s.target,examples:s.examples,materials:s.materials}
    edit(old=>({history:[entry,...old.history].slice(0,10)}))
    history(entry.id)
    if(hidden||tab!=='coach')notify('写作台已收到 3 种中英写法')
   }catch(e){if(explain(e)==='已停止')notify('已停止生成，正文保留');else fail(explain(e))}
   finally{activeJob.current=undefined;run(undefined)}
 }
 function position(id:string,pos:number){
    requestAnimationFrame(()=>{
      const el=textarea.current
      if(!el||current.current?.active!==id)return
      el.focus();el.setSelectionRange(pos,pos);select([pos,pos])
      if(pos===el.value.length)el.scrollTop=el.scrollHeight
    })
 }
 function overwrite(s:Section,text:string,from:number,to:number,checkpoint:string,extra:Partial<Draft>={}){
    const next=s.text.slice(0,from)+text+s.text.slice(to)
    edit(old=>({...extra,active:s.id,sections:old.sections.map(it=>it.id===s.id?{...s,text:next}:it)}),checkpoint)
    position(s.id,from+text.length)
 }
 function apply(item:Suggestion,text:string,append:boolean){
   if(!d)return
   const target=append?(active||d.sections.find(s=>s.kind==='intro')||d.sections[0]):d.sections.find(s=>s.id===item.target.section)
   if(!target||(!append&&!appliesTo(target,item.target))){notify('原句已变动，请改为复制或追加。');return}
   if(append)overwrite(target,(target.text.trim()?'\n\n':'')+text,target.text.length,target.text.length,'追加写作建议前')
   else overwrite(target,text,item.target.start,item.target.end,'采用新写法前')
   notify('已采纳，可从版本记录恢复原文')
 }
 function locate(id?:string,page?:number){
   const p=papers.find(x=>x.id===id&&x.hasPdf)
   if(!p){notify('库内未找到这份 PDF，请查看在线原文。');return}
   void flush().then(()=>open(p,page)).catch(e=>notify(explain(e)))
 }
 function cite(a:Article){
   if(!d)return
   if(!active){notify('请选择要插入引用的正文章节。');return}
   const index=d.citations.findIndex(x=>x.key===a.key)
   const entries=index<0?[...d.citations,a]:d.citations
   const pos=textarea.current?.selectionEnd??range.current[1]
   const code='['+(index<0?entries.length:index+1)+']'
   overwrite(active,code,pos,pos,'添加引用前',{citations:entries})
   notify('已添加引用 '+code+'，请核对上下文')
 }
 function save(a:Article){
   if(!d)return
   const selected=d.examples.some(x=>uniqueId(x)===uniqueId(a))
   if(!selected&&d.examples.length>=24){notify('本稿已选 24 条例句，请先移除部分例句。');return}
   edit({examples:selected?d.examples.filter(x=>uniqueId(x)!==uniqueId(a)):[a,...d.examples]})
   notify(selected?'已移出本稿参考':'已选为写法参考，未插入正文')
 }
 function source(m:Material){
   if(!d)return
   if(m.recordId&&d.materials.some(x=>x.recordId===m.recordId&&x.text===m.text)){notify('本稿已存有相同的摘录。');return}
   if(d.materials.length>=40){notify('本稿已有 40 条摘录，请先整理。');return}
   edit({materials:[m,...d.materials]});notify('已存入本稿，默认不发送')
 }
 const receive=useStable(()=>{
   if(!clip||!d||loading||workspace.pending||lastId.current===clip.id)return
   lastId.current=clip.id
   const {destination,...item}=clip
   if(destination&&destination!==d.id){
     notify('未能打开所选手稿，素材仍保留在原项目。');tookClip();return
   }
   source(item);switchTo('source');tookClip()
 })
 useEffect(()=>{receive()},[clip,loading,d?.id,workspace.pending,receive])
 function order(s:Section,step:number){
   if(!d)return
   const list=[...d.sections],i=list.indexOf(s)
   if(i<0||i+step<0||i+step>=list.length)return
   list.splice(i,1);list.splice(i+step,0,s);edit({sections:list},'章节排序前')
 }
 function prepare(s?:Section){mark(s?.id||'');title(s?.name||'');goal(s?.goal||'');show('section')}
 function editSection(){
    if(!d||!sectionTitle.trim())return
    const old=d.sections.find(s=>s.id===picked)
    if(old)change(old,{name:sectionTitle.trim(),goal:sectionGoal.trim()},'修改章节前')
    else{
      const s=newSection(sectionTitle.trim(),sectionGoal.trim())
      const sections=[...d.sections]
      sections.splice(active?num+1:sections.length,0,s)
      edit({sections,active:s.id},'新增章节前')
    }
    show(undefined)
 }
 function resize(e:React.PointerEvent<HTMLDivElement>){
   const node=e.currentTarget;node.setPointerCapture(e.pointerId)
   const rect=host.current!.getBoundingClientRect()
   node.onpointermove=event=>{
     const w=Math.round(Math.min(580,rect.width*.5,Math.max(317,rect.right-event.clientX)))
     size(w);localStorage.setItem('writerWidth',String(w))
   }
   node.onlostpointercapture=()=>{node.onpointermove=null}
 }
 const insertTex=useStable((snippet:string,ref?:LocalRef)=>{
   if(!d||!active||!textarea.current){notify('请先选择正文章节。');return}
   const el=textarea.current,from=el.selectionStart,to=el.selectionEnd
   const extra=ref?{localRefs:[...(d.localRefs||[]).filter(r=>r.key!==ref.key),ref]}:{}
   const wrap=!ref&&from!==to&&snippet==='$x_i$'
   const text=wrap?'$'+active.text.slice(from,to)+'$':snippet
   if(active.text.length+text.length-(wrap?to-from:0)>320000){notify('章节已接近长度上限，请另建章节。');return}
   overwrite(active,text,wrap?from:to,to,'插入 LaTeX 前',extra)
 })
 const applyTex=useStable((token:Prefix,item:Completion)=>{
    const field=textarea.current
    if(!active||!d||!field||active.text!==field.value)return
    const from=token.from
    const text=active.text.slice(0,from)+item.text+active.text.slice(token.to)
    if(text.length>320000){notify('章节已接近长度上限，请另建章节。');return}
    const extra=item.ref?{localRefs:[...(d.localRefs||[]).filter(r=>r.key!==item.ref?.key),item.ref]}:{}
    edit(old=>({...extra,sections:old.sections.map(s=>s.id===active.id?{...s,text}:s)}),'补全 LaTeX 前')
    requestAnimationFrame(()=>{
      if(textarea.current!==field||field.value!==text)return
      const a=from+item.left,b=from+item.right
      field.focus({preventScroll:true});field.setSelectionRange(a,b);select([a,b])
      if(b===field.value.length)field.scrollTop=field.scrollHeight
    })
 })
 const jumpTex=useStable((id:string,line:number)=>{
    if(!d)return
    const section=d.sections.find(s=>s.id===id)
    if(!section)return
    if(id!==d.active)navigate(id)
    const lines=section.text.split('\n')
    const offset=lines.slice(0,line-1).reduce((n,v)=>n+v.length+1,0)
    requestAnimationFrame(()=>{
      const el=textarea.current
      if(!el||current.current?.active!==id)return
      el.focus();el.setSelectionRange(offset,offset+(lines[line-1]?.length||0))
      restoreLine(el,offset)
    })
 })
 const capture=useStable(async(kind:'question'|'note')=>{
    if(!d)return
    const selection=textarea.current,section=active?.id
    const a=selection?.selectionStart??0,b=selection?.selectionEnd??0
    const quote=active?(a===b?targetFor(active,a,b,'paragraph').passage:active.text.slice(a,b)):''
    if(quote.length>24000){notify('请先选取较短的段落。');return}
    await flush()
    const owner=await lab<string>('locate',{type:'draft',id:d.id})
    if(owner)await workspace.activate(owner)
    workspace.show({view:'capture',seed:{kind,draft:d.id,detached:!owner,section,quote,
      ...(kind==='note'?{title:active?.name||d.title,body:quote}:{}),
      project:owner||workspace.active?.id}})
 })
 const viewEvidence=useStable(async(add=false)=>{
   if(!d)return
   try{
     const field=textarea.current
     const text=active?targetFor(active,field?.selectionStart??0,field?.selectionEnd??0,mode).passage.trim():''
     if(add&&(text.length<4||text.length>6000)){notify('请选择 4 至 6000 个字符，以便在稿件中唯一定位。');return}
     await flush()
     const owner=await lab<string>('locate',{type:'draft',id:d.id})
     if(!owner){notify('请先在项目稿件中关联这篇独立手稿。');return}
     if(current.current?.id!==d.id)return
     await workspace.activate(owner)
     workspace.show({view:'sources',draft:d.id,section:active?.id,version:editor.revision.current,
       quote:text.length>=4&&text.length<=6000?text:'',add,latex:tex})
   }catch(e){notify(explain(e))}
 })
 const sectionDiscussion=useStable(async()=>{
   if(!d)return
   await flush()
   const owner=await lab<string>('locate',{type:'draft',id:d.id})
   if(!owner){notify('这是独立手稿。请在项目稿件中关联后查看章节讨论。');return}
   await workspace.activate(owner)
   workspace.show({view:'records',scope:{draft:d.id,section:active?.id,label:active?.name||d.title||'本稿'}})
 })
 const props={cite:useStable(cite),locate:useStable((a:Article)=>locate(a.localId,a.page))}
 const referenceInfo=useMemo(()=>({title:d?.title||'',question:d?.question||'',examples:d?.examples||[]}),[d?.title,d?.question,d?.examples])
 const keepExample=useStable(save)
 const translateExample=useStable((a:Article)=>edit(last=>({examples:last.examples.map(e=>uniqueId(e)===uniqueId(a)?a:e)})))
 const addSource=useStable(source)
 const removeSource=useStable((id:string)=>remove(d?.materials.find(x=>x.id===id)))
 const showSource=useStable((m:Material)=>locate(m.paperId,m.page))
 if(!d)return <><header className="topbar drag"><div className="space"/><WindowControls initial={info.maximized}/></header>
   <div className="boot">{error?<><span>{error}</span><button className="secondary" onClick={()=>editor.load()}>另建空白稿</button></>:<><Loader2 className="spin"/>正在打开写作台</>}</div></>
 const left=small?!outHidden:toc
 const showLeft=!focused&&left
 const showPane=!focused&&tools
 const typesetting=showPane&&tex
 const tocAction=()=>{if(focused)focus(false);if(small)outlineHide(!outHidden);else toggleToc(!toc)}
 return <div className={'studio '+(focused?'focused ':'')+(small?'narrow ':'')+(rail?'expandedRail ':'')+(typesetting?'texLayout':'')} ref={host} style={{'--deskWidth':width+'px'} as React.CSSProperties}>
   <header className="topbar drag deskBar">
    <Button label={rail?'收起侧栏':'展开侧栏'} onClick={toggleRail}><PanelLeft/></Button>
    {workspace.active?<Button label="返回科研工作台" onClick={async()=>{await flush();workspace.navigate('home');void workspace.refresh()}}><House/></Button>:<span className="deskBrand"><Feather/>写作台</span>}<i className="deskDivider"/>
    <button className="deskName" onClick={()=>show('drafts')} title="打开或新建稿件"><span>{d.title||'未命名稿件'}</span><ChevronDown/></button>
    <Button label="新建稿件" disabled={!!job||loading} onClick={()=>editor.load()}><FilePlus2/></Button>
    <span className={'wsSaved '+(error?'warn':'')} title={error||'Ctrl S 保存'}>{error?<CloudOff/>:state==='已存本机'?<Check/>:<Save/>}{state}</span>
    <div className="space"/>
    {workspace.active&&<button className="deskProof" aria-label="稿件依据" title="稿件依据 · Ctrl Shift E" onClick={()=>viewEvidence()}><BookOpenCheck/><span>稿件依据</span></button>}
    {workspace.active&&<Menu label="与 Codex 协作" trigger={<MessagesSquare/>}>{()=> <>
       <button onClick={()=>capture('question')}><MessagesSquare/>请 Codex 改写选中段落</button>
       <button onClick={()=>capture('note')}><Quote/>保留为项目素材</button>
       <button onClick={()=>copy('paperlume://draft/'+d.id+(active?'?section='+active.id+(tex?'&tex=1':''):tex?'?tex=1':''))}><Copy/>复制当前章节链接</button>
       <button onClick={()=>viewEvidence(true)}><BookOpenCheck/>为原句关联依据</button>
       <button onClick={sectionDiscussion}><MessagesSquare/>{active?'本节讨论':'本稿讨论'}</button>
       <button onClick={()=>workspace.show({view:'records',filter:'proposal'})}><FilePenLine/>查看修改建议</button>
       <button onClick={()=>workspace.show({view:'records'})}><SquareTerminal/>协作与素材</button>
       <button onClick={()=>workspace.show({view:'git'})}><GitBranch/>项目 GitHub 资料</button>
    </>}</Menu>}
    <button className={'deskTex'+(typesetting?' active':'')} title="LaTeX 预览 · Ctrl Shift L" aria-label="LaTeX 预览" aria-pressed={typesetting} onPointerEnter={prepareTex} onFocus={prepareTex} onClick={toggleTex}>LaTeX</button>
    <Button label="版本记录" onClick={()=>show('versions')}><History/></Button>
    <Button active={focused} label={focused?'退出专注':'专注写作 · Ctrl Shift F'} onClick={()=>focus(!focused)}>{focused?<Minimize/>:<Focus/>}</Button>
    <button className="secondary deskExport" onClick={()=>show('export')}><Download/><span>导出</span></button>
    <WindowControls initial={info.maximized}/>
   </header>
   {error&&<div className="wsWarn" role="alert">{error} {editor.collision?<button className="wsLink" onClick={editor.saveCopy}>当前内容另存副本</button>:<button className="wsLink" onClick={()=>flush()}>重试保存</button>}</div>}
   <div className="deskLayout" inert={loading||undefined}>
   {small&&showLeft&&<button className="tocCover" aria-label="关闭章节侧栏" onClick={tocAction}/>}
   {showLeft&&<aside className="deskOutline">
     <div className="deskLabel"><span>稿件结构</span><Button label="新增章节" onClick={()=>prepare()}><Plus/></Button></div>
     <button className={'outlineItem briefItem '+(brief?'selected':'')} onClick={()=>navigate('brief')}><LightMark/>研究简报</button>
     <div className="wsRule"/>
     <div className="outlineList">{d.sections.map((s,i)=><button className={'outlineItem '+(s.id===d.active?'selected':'')} key={s.id} title={s.name+' · '+countWords(s)+' 字词'} onClick={()=>navigate(s.id)}>
        <i>{String(i+1).padStart(2,'0')}</i><span>{s.name}</span>{s.text.trim()&&<b/>}
     </button>)}</div>
     <button className="outlineItem bibliography" onClick={()=>show('bibliography')}><Quote/><span>参考文献</span><i>{refs?.order.length||0}</i></button>
     <div className="deskCount"><div className="wsBetween"><span>已动笔</span><span>{d.sections.filter(s=>s.text.trim()).length} / {d.sections.length} 节</span></div>
      <div>{d.sections.map(s=><i key={s.id} className={s.text.trim()?'filled':''}/>)}</div>
      <p>全文 {total.toLocaleString()} 字词</p></div>
   </aside>}
   <section className="deskPaper">
    <div className="deskTools">
      <Button active={showLeft} label="切换提纲" onClick={tocAction}><ListTree/></Button><i className="deskDivider"/>
      {brief?<span>研究简报</span>:<>
        <span className="wsIndex">{String(num+1).padStart(2,'0')}</span>
        <span className="deskTrail">{active.name}</span>
        <Menu label="编辑章节" align="left" trigger={<ChevronDown/>}>{()=> <>
          <button onClick={()=>prepare(active)}><PenLine/>编辑章节</button>
          <button onClick={()=>order(active,-1)} disabled={num<=0}><ArrowUp/>上移一节</button>
          <button onClick={()=>order(active,1)} disabled={num>=d.sections.length-1}><ArrowDown/>下移一节</button>
          <button className="danger" disabled={d.sections.length<=1} onClick={()=>show('remove')}><Trash2/>删除此节</button>
        </>}</Menu>
       </>}
      <div className="space"/>
      {active&&<><Select label="正文字号" options={{small:'小号',normal:'标准',large:'大号'}} value={language} onChange={lang}/>
        <Button label="复制本节" disabled={!active.text} onClick={()=>copy(active.text)}><Copy size={14}/></Button></>}
      {job&&!showPane&&<button className="wsLink" onClick={()=>switchTo('coach')}><Loader2 className="spin"/>正在生成</button>}
      <Button label="切换写作助手" active={showPane} onClick={()=>{if(focused){focus(false);toggleTools(true)}else toggleTools(!tools)}}><PanelRight/></Button>
    </div>
    {brief?<div className="briefScroll" ref={draftArea}>
     <div className="briefBody">
      <div className="briefRoute">
       <div><span><Feather/>研究简报</span><small>已填 {fields.filter(([k])=>d[k].trim()).length} / 4</small></div>
       <h1>{!d.question.trim()?'先写下你的问题':!d.approach.trim()?'怎样验证你的想法？':'梳理论文的论证过程'}</h1>
       <nav aria-label="简报导航">{fields.map(([key,label],i)=><button type="button" className={d[key].trim()?'filled':''} key={key} title={'定位到'+label}
         onClick={()=>{
           const field=draftArea.current?.querySelector<HTMLTextAreaElement>('.f'+key+' textarea')
           field?.focus({preventScroll:true});field?.scrollIntoView({block:'center',behavior:'instant'})
         }}>
         <i>{d[key].trim()?<Check/>:'0'+(i+1)}</i><span>{['问题','方法','证据','边界'][i]}</span>
       </button>)}</nav>
      </div>
      <div className="briefFields">
       <label className="wsTitleInput">暂定题目<input aria-label="暂定题目" maxLength={250} value={d.title} placeholder="给这篇稿件起个名字" onChange={e=>edit({title:e.target.value})}/></label>
       <label>目标会议<input aria-label="目标会议" maxLength={120} value={d.venue} placeholder="选填" onChange={e=>edit({venue:e.target.value})}/></label>
       {fields.map(([field,label,placeholder])=><label key={field} className={'f'+field}>{label}<textarea rows={field==='question'?3:2} aria-label={label} maxLength={2100} value={d[field]} placeholder={placeholder} onChange={e=>edit({[field]:e.target.value})}/></label>)}
      </div>
      <p className="wsFine">简报只用于构思和写作建议，导出正文时自动略过。</p>
     </div>
    </div>:<div className="writingSheet" key={active.id} ref={draftArea}>
      <div className="wsSectionHeader"><h1 onDoubleClick={()=>prepare(active)}>{active.name}</h1>
        {active.goal&&<p>{active.goal}</p>}
      </div>
      <textarea className={'deskText '+language} ref={textarea} aria-label="论文正文" spellCheck={false} autoComplete="off" maxLength={320000}
       value={active.text} placeholder="写下第一句，或者粘贴已有草稿。选中一句或一段，按 Ctrl + Enter 比较三种写法。"
       onSelect={e=>select([e.currentTarget.selectionStart,e.currentTarget.selectionEnd])} onChange={e=>change(active,{text:e.target.value})}/>
    </div>}
    {!hidden&&!!chosenLength&&active&&workspace.active&&<SelectionShelf key={active.id} field={textarea} source={()=>viewEvidence(true)} capture={capture}/>}
    <div className="deskFoot">
      {brief?<button className="wsLink" onClick={()=>navigate(d.sections[0].id)}>直接写正文<ArrowRight/></button>:<>
        <span className="wsFine">{chosenLength?'已选 '+chosenLength+' 字符':countWords(active).toLocaleString()+' 字词'}</span>
        <div className="wsChips scope">{(['sentence','paragraph'] as const).map(v=><button key={v} className={mode===v?'active':''} onClick={()=>task(v)}>{v==='sentence'?'句子':'段落'}</button>)}</div>
       </>}
      <div className="space"/>
      <button className="primary" title="预览本次请求 · Ctrl Enter" disabled={!!job} onClick={()=>request()}><Sparkles/>{brief?'生成提纲与开头':!chosenLength?(mode==='sentence'?'改写本句':'改写本段'):'改写选区'}<span>{efforts[d.effort]}</span></button>
    </div>
   </section>
   <div className="deskSizer" hidden={!showPane||tex} onPointerDown={resize} onDoubleClick={()=>size(390)} title="拖动调整宽度"/>
   {typesetting&&<Typesetter read={locate} key={d.id} d={d} active={active} hidden={hidden} editor={editor} papers={papers}
        source={textarea} apply={applyTex} insert={insertTex} jump={jumpTex} close={()=>setTex(false)}/>}
   <aside className="deskInspector" hidden={!showPane||tex}>
     <div className="deskTabs">
       <button aria-pressed={tab==='coach'} onClick={()=>switchTo('coach')}><Sparkles/>建议{job&&<i/>}</button>
       <button aria-pressed={tab==='paper'} onClick={()=>switchTo('paper')}><BookOpenCheck/>顶会参考</button>
       <button aria-pressed={tab==='source'} onClick={()=>switchTo('source')}><GitBranch/>私库证据</button>
     </div>
     <div className="deskPanel" ref={pane} key={d.id}>
       <div hidden={tab!=='coach'}><Coach {...props} d={d} current={previous} choose={history} edit={e=>edit({effort:e})}
         preference={s=>edit({request:s})} request={request} apply={apply} outline={confirm} switchTo={switchTo}
         running={job} error={failure} settings={settings} online={info.keyAvailable}/></div>
       {(seenExamples||tab==='paper')&&<div hidden={tab!=='paper'}><ReferencePanel {...props} doc={referenceInfo} kind={active?.kind||'intro'} save={keepExample} translated={translateExample}/></div>}
       {(seenSources||tab==='source')&&<div hidden={tab!=='source'}><EvidencePanel items={d.materials} add={addSource} remove={removeSource} locate={showSource}/></div>}
     </div>
   </aside>
  </div>
  {preview&&<PreviewDialog proposal={preview} send={submit} close={()=>ask(undefined)}/>}
  {suggestion&&<Modal title="采用这份提纲" close={()=>confirm(undefined)}><div className="wsForm">
    <p>已有正文的章节会保留在前面。空白章节将由下面的新提纲替换，原提纲会保存到版本记录。</p>
    {suggestion.result.outline.map((o,i)=><div key={i}><strong>{i+1}. {o.heading}</strong><p className="wsFine">{o.goal}</p></div>)}
    <button className="primary wsFull" onClick={()=>{edit(withOutline(d,suggestion.result.outline),'替换空白提纲前');confirm(undefined)}}><Check/>采用提纲</button>
  </div></Modal>}
  {panel==='section'&&<Modal title={picked?'编辑章节':'新增章节'} close={()=>show(undefined)}><div className="wsForm">
    <input aria-label="章节名称" placeholder="章节名称" maxLength={140} value={sectionTitle} onChange={e=>title(e.target.value)}/>
    <textarea aria-label="本节目的" placeholder="这节需要回答什么问题？" rows={4} maxLength={520} value={sectionGoal} onChange={e=>goal(e.target.value)}/>
    <button className="primary wsFull" disabled={!sectionTitle.trim()} onClick={editSection}>保存章节</button>
  </div></Modal>}
  {panel==='remove'&&active&&<Modal title="删除章节" close={()=>show(undefined)}><div className="wsForm"><p>《{active.name}》及本节正文会移出稿件。删除前自动保存一个版本。</p>
   <button className="secondary danger" onClick={()=>{const sections=d.sections.filter(s=>s.id!==active.id);edit({sections,active:sections[0]?.id||'brief'},'删除章节前');show(undefined)}}>删除此节</button></div></Modal>}
  {removing&&<Modal title="移除这条摘录" close={()=>remove(undefined)}><div className="wsForm"><p className="wsPath">{removing.name}</p><p>从当前材料列表移除。原文件、历史建议和已有本地快照仍会保留。</p><button className="secondary danger" onClick={()=>{edit({materials:d.materials.filter(m=>m.id!==removing.id)});remove(undefined)}}>从此稿移除</button></div></Modal>}
  {panel==='bibliography'&&<Modal title="参考文献" close={()=>show(undefined)}><div className="wsForm">
    {!refs?.order.length&&<p>在正文章节打开“顶会参考”，点击“引用”即可插入编号。完整来源会列在文末。</p>}
    {!!refs?.missing.length&&<div className="wsWarn">待核对的引用键　{refs.missing.join('、').slice(0,260)}</div>}
    {refs?.order.map((r,i)=><button key={r.key} className="wsPath wsLink" disabled={!r.url&&!r.paperId} onClick={()=>r.url?call('link',{url:r.url}):locate(r.paperId)}>[{i+1}] {citeInText(r)}</button>)}
    <button className="secondary wsFull" onClick={()=>{switchTo('paper');show(undefined)}}>查看顶会参考</button>
  </div></Modal>}
  {(panel==='drafts'||panel==='versions'||panel==='export')&&<DraftDialog papers={papers} catalog={catalog} panel={panel} d={d} busy={!!job} editor={editor} close={()=>show(undefined)}/>}
 </div>
}

function LightMark(){return <Sparkles/>}
