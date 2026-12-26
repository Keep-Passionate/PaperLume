import {useContext,useEffect,useMemo,useRef,useState,type RefObject} from 'react'
import {Languages,ArrowLeftRight,BookMarked,BookOpen,ChevronLeft,ChevronRight,ChevronsLeftRight,Columns2,Copy,Link2,MessagesSquare,Minus,Plus,Scan,Search,Table2,X} from 'lucide-react'
import {Reading,readData,short,citation,type Edge,type Catalog} from '../catalog'
import {ExcerptTranslation} from './ExcerptTranslation'
import {copy,explain,notify,type Preferences} from '../bridge'
import {Button,Select} from '../ui'
import {PdfView,type PdfHandle,type PdfSelection} from '../pdf/PdfView'
import type {Paper} from '../types'
import {useDesk,type Comparison} from './types'
import {closestPaper,comparisonLink} from './pair'
import {Blank,Busy,Sheet} from './Sheet'
import './parallel.css'

const empty:never[]=[]
const axes=['研究问题','方法与证据单元','对照基线','数据与指标','成本与局限']
type Criteria=Record<string,Record<string,string>>
type Position={id:string;page:number;excerpt?:PdfSelection;translation?:string}
type Pair=[Position,Position]
const point=(p:Paper,n?:number):Position=>({id:p.id,page:Math.min(p.pages,Math.max(1,n||p.page||1))})

function DocumentColumn({doc,prefs,pos,label,paper,others,change,replace}:{
 doc:RefObject<PdfHandle|null>;prefs:Preferences;pos:Position;label:string;paper:Paper;others:Paper[]
 change:(delta:Partial<Position>)=>void;replace:(p:Paper)=>void
}){
 const desk=useDesk(),{catalog}=useContext(Reading)
 const field=useRef<HTMLInputElement>(null)
 const [zoom,setZoom]=useState<number|'width'|'page'>('width'),[level,scale]=useState(1)
 const [typing,type]=useState<string>(),[finding,toggle]=useState(false)
 const [term,find]=useState(''),[results,update]=useState({current:0,total:0,done:true})
 const {page,excerpt}=pos
 const [translated,showTranslation]=useState(false)
 const go=(n:number)=>doc.current?.goTo(Math.max(1,Math.min(n,paper.pages)))
 const jumps=catalog[paper.id]?.jumps||[]
 const current=jumps.find(j=>j.page===page)
 const labelOptions=useMemo(()=>Object.fromEntries(others.map(t=>[t.id,short(t,catalog)])),[others,catalog])
 useEffect(()=>{
   const timer=window.setTimeout(()=>doc.current?.search(term.trim()),term?108:0)
   return ()=>clearTimeout(timer)
 },[term])
 function search(on:boolean){
   toggle(on)
   if(!on){find('');doc.current?.search('')}
   else requestAnimationFrame(()=>field.current?.select())
 }
 function accept(s:PdfSelection|null){
   if(!s)return
   if(s.text.length>12000){notify('这段文字超过 12000 字，请缩小选择范围。');return}
   showTranslation(false)
   change({excerpt:s,translation:undefined})
 }
 return <section className="dualPane" aria-label={label+'原文'} onKeyDown={e=>{
   if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();e.stopPropagation();search(true)}
   if(finding&&e.key==='Escape'){e.preventDefault();e.stopPropagation();search(false)}
 }}>
  <div className="dualBar">
   <i/>
   <Select cls="dualPicker" value={paper.id} options={labelOptions} label={label+'论文'} onChange={id=>replace(others.find(p=>p.id===id)!)}/>
   <span className="dualEdition" title={paper.title}>{citation(paper)}</span>
   <div className="space"/>
   <Button label={label+'上一页'} disabled={page===1} onClick={()=>go(page-1)}><ChevronLeft/></Button>
   <input className="dualNum" aria-label={label+'页码'} value={typing??String(page)} inputMode="numeric" maxLength={6}
     onFocus={e=>e.currentTarget.select()} onChange={e=>type(e.target.value.replace(/\D/g,''))}
     onBlur={()=>{if(typing&&Number(typing))go(Number(typing));type(undefined)}}
     onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){type(undefined);e.preventDefault();e.stopPropagation()}}}/>
   <span className="dualOf">/ {paper.pages}</span>
   <Button label={label+'下一页'} disabled={page===paper.pages} onClick={()=>go(page+1)}><ChevronRight/></Button>
   <i className="splitMarks"/>
   <Button label={label+'缩小'} cls="dualScale" onClick={()=>setZoom(Math.max(.2,level/1.2))}><Minus/></Button>
   <button className="dualZoom" aria-label={label+'适应宽度'} title="适应宽度" onClick={()=>setZoom('width')}>{Math.round(level*100)}%</button>
   <Button label={label+'放大'} cls="dualScale" onClick={()=>setZoom(Math.min(5,level*1.2))}><Plus/></Button>
   <Button label={label+'整页'} active={zoom==='page'} onClick={()=>setZoom(zoom==='page'?'width':'page')}>{zoom==='page'?<ChevronsLeftRight/>:<Scan/>}</Button>
   <Button label={label+'查找'} active={finding} onClick={()=>search(!finding)}><Search/></Button>
  </div>
  {finding&&<div className="dualFind">
    <Search/><input spellCheck={false} ref={field} value={term} placeholder={'在'+short(paper,catalog)+' 中查找'} aria-label={label+'检索词'}
     onChange={e=>find(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();doc.current?.nextMatch(e.shiftKey)}}}/>
    <code>{term?(results.current+' / '+results.total+(results.done?'':'…')):''}</code>
    <Button label={label+'上一个匹配'} disabled={!results.total} onClick={()=>doc.current?.nextMatch(true)}><ChevronLeft/></Button>
    <Button label={label+'下一个匹配'} disabled={!results.total} onClick={()=>doc.current?.nextMatch()}><ChevronRight/></Button>
    <Button label={label+'关闭查找'} onClick={()=>search(false)}><X/></Button>
  </div>}
  <PdfView ref={doc} url={'https://papers.paperlume.invalid/'+paper.id+'.pdf'} initialPage={page}
    notes={empty} preview cue={excerpt} zoom={zoom} onZoom={setZoom} onZoomLevel={scale} onSelect={accept} onSearch={update}
    onReady={()=>{}} onNote={()=>{}} onError={notify} onPage={n=>change({page:n})}/>
  {translated&&excerpt&&<ExcerptTranslation paper={paper.id} selection={excerpt} prefs={prefs} value={pos.translation}
   save={translation=>change({translation})} close={()=>showTranslation(false)}/>}
  <div className="dualStops">
    {excerpt?<><button className="dualExcerpt" title={excerpt.text} onClick={()=>doc.current?.goTo(excerpt.page,excerpt.rects[0])}>
      <b>选段 · {excerpt.page}</b><span>{excerpt.text}</span></button>
      <button className="dualTranslate" aria-label={label+'翻译选段'} title={pos.translation?'显示已完成的译文':'使用 '+prefs.model+' 翻译这段文字，已完成的译文会随摘记保存'} aria-pressed={translated}
       onClick={()=>showTranslation(!translated)}><Languages/>翻译</button>
      <Button label={label+'复制选段'} onClick={()=>copy(excerpt.text)}><Copy/></Button>
      <Button label={label+'移除选段'} onClick={()=>{doc.current?.clearSelection();showTranslation(false);change({excerpt:undefined,translation:undefined})}}><X/></Button>
    </>:<>
      {jumps.length?<><span>精读</span>{jumps.slice(0,8).map((s,i)=><button className="dualStop" key={i}
       title={s.comment} aria-pressed={page===s.page} onClick={()=>go(s.page)}>{s.page}</button>)}
       <span title={current?.comment} className="dualTip">{current?.comment||'选择页码查看导读'}</span></>:<span className="dualTip" title={paper.title}>{paper.title}</span>}
    </>}
    <div className="space"/>
    <button className="labOption" title="在阅读器中查看批注和翻译" onClick={()=>desk.open(paper,page)}><BookOpen/>精读</button>
  </div>
 </section>
}

function Matrix({papers,edges,criteria,locate}:{papers:Paper[];edges:Edge[];criteria:Criteria;locate:(id:string,n:number)=>void}){
 const {catalog}=useContext(Reading)
 const shared=edges.filter(e=>e.origin!=='candidate'&&papers.some(p=>p.id===e.from)&&papers.some(p=>p.id===e.to))
 return <article className="dualMatrix">
   <div className="dualPaperHeads">
   {papers.map((p,i)=><header key={p.id}>
    <div><b>{i?'02':'01'}</b>{short(p,catalog)}<small>{citation(p)}</small></div>
    <h3>{p.title}</h3>
    {catalog[p.id]?.summary&&<p>{catalog[p.id].summary}</p>}
    {catalog[p.id]?.jumps?.map((j,k)=><button className="dualSource" key={k} onClick={()=>locate(p.id,j.page)}><b>p. {j.page}</b><span>{j.comment}</span></button>)}
   </header>)}
   </div>
   {shared.map((e,i)=><aside key={i}>
     <b>{short(papers.find(p=>p.id===e.from)!,catalog)}{e.kind==='cite'?' 引用 ':' 对照 '}{short(papers.find(p=>p.id===e.to)!,catalog)}</b>
     <span>{e.basis}</span>
     {e.page&&<button className="labOption" onClick={()=>locate(e.from,e.page!)}>核对第 {e.page} 页</button>}
   </aside>)}
   {axes.map(axis=><section key={axis}><h4>{axis}</h4><div>
     {papers.map(p=><p key={p.id}>{criteria[p.id]?.[axis]||<small>尚未记录</small>}</p>)}
   </div></section>)}
 </article>
}

function sourceText(p:Paper,position:Position,catalog:Catalog){
 const selection=position.excerpt
 return '《'+short(p,catalog)+'》第 '+(selection?.page||position.page)+' 页'+(selection?'\n'+selection.text:'')+(position.translation?'\n\n机器译文\n'+position.translation:'')
}

export default function Parallel({initial,prefs}:{initial:Comparison;prefs:Preferences}){
 const {show,projectPapers,overview,active}=useDesk(),{catalog,initialEdges}=useContext(Reading)
 const items=useMemo(()=>projectPapers.filter(p=>p.hasPdf),[projectPapers])
 const [edges,connect]=useState<Edge[]|undefined>(initialEdges),[criteria,finish]=useState<Criteria>({})
 const first=initial.left?items.find(t=>t.id===initial.left):items[0]
 const second=initial.right?items.find(t=>t.id===initial.right):first&&edges&&closestPaper(first.id,items,edges)
 const pairOf=():Pair|undefined=>first&&second&&first.id!==second.id?[point(first,initial.leftPage),point(second,initial.rightPage)]:undefined
 const [pair,set]=useState(pairOf),[matrix,tab]=useState(false)
 const left=useRef<PdfHandle>(null),right=useRef<PdfHandle>(null)
 const id=active!.id
 const close=()=>show(initial.restore)
 useEffect(()=>{
   if(edges&&!matrix)return
   let live=true
   void readData<Edge[]>('graph.edges',[]).then(r=>{if(live)connect(r)}).catch(e=>{if(live){connect([]);notify(explain(e))}})
   return ()=>{live=false}
 },[id,matrix])
 useEffect(()=>{
   if(!matrix)return
   let live=true
   void readData<Criteria>('graph.criteria',{}).then(r=>{if(live)finish(r)}).catch(e=>{if(live)notify(explain(e))})
   return ()=>{live=false}
 },[matrix])
 useEffect(()=>{
   if(!pair&&first&&second&&first.id!==second.id)set(pairOf())
 },[first,second,pair,initial])
 const papers=pair?.map(side=>items.find(t=>t.id===side.id))
 if(!overview||(!pair&&!initial.right&&!edges))return <Sheet title="论文对读" wide close={close}><Busy/></Sheet>
 if((!pair&&(!first||!second||first.id===second.id))||papers?.some(p=>!p))return <Sheet title="论文对读" close={close}>
    <Blank>请在同一个项目中选择两篇有全文的论文。</Blank>
    <button className="secondary" onClick={()=>show({view:'papers'})}>管理项目文献</button></Sheet>
 if(!pair||!papers)return <Sheet title="论文对读" wide close={close}><Busy/></Sheet>
 const docs=papers as Paper[]
 const pins=pair.map(s=>s.excerpt?.page||s.page)
 const link=(a:number,b:number)=>comparisonLink(id,pair[0].id,a,pair[1].id,b)
 const count=pair.filter(p=>p.excerpt).length
 function capture(ask:boolean){
   const text=docs.map((p,i)=>sourceText(p,pair![i],catalog)).join('\n\n')
   const goal=ask?'请核对这两页，区分证据单元、评测条件和成本。用中文说明可比与不可比之处，逐项注明原文页码，并保留对读链接。\n\n':''
   show({view:'capture',seed:{kind:ask?'question':'evidence',paper:docs[0].id,page:pins[0],project:id,
     title:(docs.map(p=>short(p,catalog).slice(0,72)).join(' × ')+(ask?' · 交叉核对':' · 对读摘记')),
     body:goal+text+'\n\n'+link(pins[0],pins[1]),
     quote:docs.map(p=>short(p,catalog).slice(0,125)+'  ·  '+citation(p).slice(0,65)+'\npaperlume://paper/'+p.id).join('\n\n')}})
 }
 function locate(paper:string,page:number){
   tab(false)
   const viewer=pair![0].id===paper?left:right
   viewer.current?.goTo(page)
 }
 return <Sheet title="论文对读" wide close={close} actions={<>
   <div className="labPills dualMode">
     <button aria-pressed={!matrix} onClick={()=>tab(false)}><Columns2/>并排阅读</button>
     <button aria-pressed={matrix} onClick={()=>tab(true)}><Table2/>研究对比</button>
   </div>
   <Button label="交换左右" onClick={()=>set(p=>p&&[p[1],p[0]])}><ArrowLeftRight/></Button>
   <button className="secondary dualLink" title="复制当前可见的两个页码" onClick={()=>copy(link(pair[0].page,pair[1].page))}><Link2/>复制对读链接</button>
 </>} foot={<>
   <span className="dualHint">{pair.some(t=>t.translation)?'已完成的机器译文会与原文一起保存。':count?'已保留 '+count+' 段原文，保存时使用选段所在页。':'双击段落或拖选文字，可同时保留左右各一段。'}</span>
   <div className="space"/>
   <span className="dualCount" title="保存时使用的原文页码">{pins[0]}　×　{pins[1]}</span>
   <button className="secondary" onClick={()=>capture(false)}><BookMarked/>存为证据</button>
   <button className="primary" onClick={()=>capture(true)}><MessagesSquare/>问 Codex</button>
 </>}>
  <div className="dualRead">
    <div className="dualSurface" inert={matrix}>
      {docs.map((p,i)=><DocumentColumn key={p.id} prefs={prefs} doc={i?right:left} label={i?'右侧':'左侧'} pos={pair[i]} paper={p} others={items.filter(t=>t.id!==pair[1-i].id)}
        replace={next=>set(prev=>prev?.map(x=>x.id===p.id?point(next):x) as Pair)}
        change={delta=>set(prev=>prev?.map(x=>x.id===p.id?{...x,...delta}:x) as Pair)}/>)}
    </div>
    {matrix&&<Matrix papers={docs} edges={edges||[]} criteria={criteria} locate={locate}/>}
  </div>
 </Sheet>
}
