import {useContext,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowUpRight,BookOpenCheck,Check,Columns2,FilePenLine,Link2,LockKeyhole,MessagesSquare,Plus,TextSelect} from 'lucide-react'
import {explain,notify} from '../bridge'
import {Reading,short} from '../catalog'
import {Select} from '../ui'
import {Blank,Busy,Finder,Sheet,useAction} from './Sheet'
import {lab,roles,ticket,useDesk,type GroundPanel,type Grounding,type RecordItem} from './types'
import './passages.css'

const states={matched:'可定位',changed:'原句有变',removed:'章节已移除',ambiguous:'原句不唯一'}
type Item=Omit<Grounding,'revision'>&Pick<RecordItem,'id'|'section'|'paper'|'page'|'quote'|'body'|'title'|'author'|'localOnly'>&{
 status:keyof typeof states;at:number;line:number;available:boolean;matched:boolean;heading:string;savedRevision:number
}
type Page={revision:number;items:Item[];more:boolean}
type Hit={paper:string;page:number;excerpt:string}
const check=(r:Item)=>r.status!=='matched'||!r.matched||!!r.otherPages.length
const compact=(s:string)=>s.replace(/\s+/g,' ').trim()
const cut=(s:string,max=72)=>s.length>max?s.slice(0,max)+'…':s
const here={all:'本稿',section:'当前章节',check:'待核对'}

export default function Passages({initial}:{initial:GroundPanel}){
 const {active,overview,revision,show,open,write,projectPapers}=useDesk()
 const {catalog}=useContext(Reading)
 const {draft,section,quote}=initial
 const project=active!.id
 const [scope,filter]=useState<keyof typeof here>('all'),[offset,page]=useState(0)
 const [batch,set]=useState<Page>(),[error,report]=useState('')
 const add=!!initial.add
 const title=overview?.drafts.find(d=>d.id===draft)?.title
 const papers=useMemo(()=>new Map(projectPapers.map(p=>[p.id,p])),[projectPapers])
 const inSection=scope==='section'?section:undefined
 useEffect(()=>{
   if(add)return
   let live=true
   set(undefined);report('')
   void lab<Page>('sources',{project,draft,section:inSection,offset,limit:24}).then(data=>{
      if(live)set(data)
   }).catch(e=>{if(live)report(explain(e))})
   return ()=>{live=false}
 },[project,draft,inSection,revision,offset,add])
 if(add)return <AddSource initial={initial}/>
 const matches=batch?.items.filter(t=>scope!=='check'||check(t))||[]
 const select=()=>{if(!section||!quote){write(draft,section,initial.latex);notify('在正文中选中一句话，点「关联依据」即可。')}else show({...initial,add:true})}
 const ask=()=>show({view:'capture',seed:{kind:'question',project,draft,section,quote,title:'核查论述与文献出处',
   body:'请先用 paperlume_sources 查看已有依据，再读项目中的论文页。'+(quote?'核查所选原句':'列出本节需要文献支持的关键句')+'，逐项说明论据与限制。用 paperlume_material 的 grounding 保存可定位的简短原文、物理页码和用途。找不到依据时明确标为待核实，保留稿件原文。'}})
 return <Sheet title="稿件依据" wide foot={<>
   <button className="secondary" onClick={ask}><MessagesSquare/>让 Codex 核查</button><div className="space"/>
   <button className="primary" onClick={select}><Plus/>{quote?'关联当前原句':'去选原句'}</button>
 </>}>
  <div className="sourceAudit">
   <div className="sourceHeading"><span>{title||'当前手稿'}</span>{batch&&<small>版本 {batch.revision}</small>}</div>
   <div className="labInline"><div className="labPills">{(Object.keys(here) as (keyof typeof here)[]).filter(t=>t!=='section'||section).map(t=>
    <button key={t} aria-pressed={scope===t} onClick={()=>{page(0);filter(t)}}>{here[t]}</button>)}</div><div className="space"/>
    {batch&&<span className="proofMeta">本页 {batch.items.length} 条 · {batch.items.filter(check).length} 条待核对</span>}
   </div>
   <p className="labHint">自动比对稿件原句和论文页文字。论据是否充分，仍需结合上下文判断。</p>
   {error?<div role="alert" className="labMessage">{error}</div>:!batch?<Busy/>:
    matches.length===0?<Blank>{scope==='check'?'本页未发现失配或跨页重复的摘录。':'还没有对应记录。选中原句后，搜索项目论文并添加原文摘录。'}</Blank>:
    matches.map(r=>{
     const p=papers.get(r.paper),matched=r.status==='matched'
     const another=batch.items.find(q=>q.section===r.section&&q.quote===r.quote&&q.available&&q.paper!==r.paper)
     return <article className={'proofItem'+(check(r)?' issue':'')} key={r.id}>
       <div className="proofTop"><b>{roles[r.role]}</b><span>{r.heading||'原章节'}{matched?' · 第 '+r.line+' 行':''}</span>
        {r.localOnly?<LockKeyhole aria-label="仅研光可见"/>:r.author==='codex'?<small>Codex</small>:null}
        <em>{!matched?states[r.status]:!r.available?'原文不可用':!r.matched?'摘录有变':r.otherPages.length?'跨页重复':'两处均可定位'}</em>
       </div>
       <button className="proofText" disabled={!matched} title="在手稿中选中原句" onClick={()=>write(draft,r.section,initial.latex,{query:r.quote,offset:r.at,revision:batch.revision})}>
         <FilePenLine/><span>{r.quote}</span>{matched&&<ArrowUpRight/>}
       </button>
       {p&&r.available&&<button className="proofText paper" onClick={()=>open(p,r.page,undefined,{view:'record',id:r.id},{highlight:r.indexed})} title={p.title}>
         <BookOpenCheck/><span><strong>{short(p,catalog)} · {p.year} · p.{r.page}</strong>{r.excerpt}</span><ArrowUpRight/>
       </button>}
       {!!r.otherPages.length&&<small className="repeatLine">相同文字还见于第 {r.otherPages.join('、')} 页，可能是重复页眉。</small>}
       <p>{r.body}</p>
       <div className="labInline">
         {p&&another&&<button className="labOption" onClick={()=>show({view:'compare',left:p.id,leftPage:r.page,right:another.paper,rightPage:another.page,restore:{view:'record',id:r.id}})}><Columns2/>对读两处出处</button>}
         <div className="space"/><button className="labOption" onClick={()=>show({view:'record',id:r.id})}>查看记录<ArrowUpRight/></button>
       </div>
     </article>
    })}
   {(offset>0||batch?.more)&&<div className="labInline"><button className="secondary" disabled={!offset} onClick={()=>page(offset-24)}>上一页</button>
    第 {1+offset/24} 页<button className="secondary" disabled={!batch?.more} onClick={()=>page(offset+24)}>下一页</button></div>}
  </div>
 </Sheet>
}

function AddSource({initial}:{initial:GroundPanel}){
 const {active,show,refresh,projectPapers}=useDesk()
 const {catalog}=useContext(Reading)
 const {quote,draft,section}=initial
 const [receipt]=useState(ticket)
 const project=active!.id
 const options=useMemo(()=>projectPapers.filter(p=>p.hasPdf&&p.pages>0),[projectPapers])
 const [query,search]=useState(''),[results,hits]=useState<Hit[]>([]),[warning,warn]=useState('')
 const [paper,choose]=useState(options[0]?.id||''),[page,turn]=useState(1)
 const [excerpt,clip]=useState(''),[body,note]=useState(''),[local,lock]=useState(false),[role,kind]=useState<Grounding['role']>('background')
 const [sample,read]=useState<{text:string;offset:number;total:number}>()
 const [dirty,changed]=useState(false)
 const input=useRef<HTMLTextAreaElement>(null)
 const entry=options.find(p=>p.id===paper)
 const {run,error,busy,report}=useAction()
 const keyword=query.trim()
 useEffect(()=>{
   let live=true
   hits([]);warn('')
   if(keyword.length<2)return
   const id=setTimeout(()=>void lab<{items:Hit[]}>('find',{area:'pages',query:keyword,project,limit:12})
    .then(v=>{if(live){hits(v.items);if(!v.items.length)warn('项目全文未检出此词，可以指定论文和页码。')}})
    .catch(e=>{if(live)warn(explain(e))}),90)
   return ()=>{live=false;clearTimeout(id)}
 },[project,keyword])
 function reset(id:string,n:number,text=''){
   choose(id);turn(n);clip(text);read(undefined);report('');changed(true)
 }
 function adopt(){
   const el=input.current
   if(!el)return
   const text=el.value.slice(el.selectionStart,el.selectionEnd).trim()
   if(text.length<12||text.length>520){report('请在页内选择连续的 12 至 520 个字符。');return}
   clip(text);changed(true);report('');read(undefined)
 }
 const view=(offset=0)=>run(async()=>read(await lab('page',{project,paper,page,length:14000,offset})))
 const commit=()=>run(async()=>{
   const result=await lab<RecordItem>('material',{project,draft,section,quote,kind:'evidence',paper,page,
     title:cut(short(entry!,catalog),70)+' · '+roles[role]+' · p.'+page,body:body.trim(),localOnly:local,
     grounding:{revision:initial.version,role,excerpt:excerpt.trim()},ticket:receipt})
   await refresh();show({view:'record',id:result.id})
 })
 const ok=entry&&page>0&&Number.isInteger(page)&&page<=entry.pages&&quote&&quote.length>=4&&section
 return <Sheet title="关联论文依据" wide back={{...initial,add:false}} changed={dirty} foot={<>
   <label className="labCheck"><input type="checkbox" checked={local} onChange={e=>lock(e.target.checked)}/>仅研光可见</label>
   <div className="space"/><button className="primary" disabled={busy||!ok||excerpt.trim().length<12||!body.trim()} onClick={commit}><Check/>核对并保存</button>
 </>}>
  <div className="sourceAudit">
   <div className="sourceHeading"><span>手稿原句</span><small>版本 {initial.version}</small></div>
   <blockquote className="labQuote">{quote}</blockquote>
   {(!quote||quote.length<4)&&<p className="labMessage">请先选取至少 4 个字符的原句。</p>}
   {!options.length?<Blank>请先为项目论文添加可检索的 PDF。</Blank>:<>
    <Finder value={query} onChange={search} label="在项目 PDF 中找出处，也可以直接选论文和页码"/>
    {warning&&<p className="labHint">{warning}</p>}
    {!!results.length&&<div className="proofHits">{results.map(h=>{
      const p=options.find(v=>v.id===h.paper)
      if(!p)return null
      return <button key={h.paper+h.page} onClick={()=>{reset(h.paper,h.page,h.excerpt.replace(/^…|…$/g,'').trim().slice(0,520));search('')}}>
        <b>{short(p,catalog)} · p.{h.page}</b><span>{compact(h.excerpt)}</span>
      </button>
    })}</div>}
    <div className="proofForm">
     <Select label="依据论文" value={paper} options={Object.fromEntries(options.map(p=>[p.id,short(p,catalog)+' · '+p.year]))} onChange={id=>reset(id,1,excerpt)}/>
     <label className="labField"><input aria-label="论文物理页码" type="number" min={1} max={entry?.pages} value={page||''} onChange={e=>reset(paper,+e.target.value,excerpt)}/></label>
     <small>/ {entry?.pages} 页</small>
     <button className="secondary" disabled={busy||!ok} onClick={()=>sample?read(undefined):view()}><TextSelect/>{sample?'收起':'从页内选择'}</button>
    </div>
    {sample&&<>
     <label className="labField">本页文字 · 选取连续原文<textarea aria-label="本页文字" readOnly ref={input} value={sample.text} rows={8}/></label>
     <div className="labInline">{sample.offset>0&&<button className="labOption" onClick={()=>view(Math.max(0,sample.offset-14000))}>上段</button>}
      {sample.total>sample.offset+sample.text.length&&<button className="labOption" onClick={()=>view(sample.offset+sample.text.length)}>下段</button>}
      <div className="space"/><button className="labOption" onClick={adopt}><Link2/>采用选段</button></div>
    </>}
    <label className="labField">论文摘录 · {excerpt.trim().length} / 520<textarea aria-label="论文摘录" value={excerpt} onChange={e=>{clip(e.target.value);changed(true)}} maxLength={520} rows={3} placeholder="粘贴该页的连续原文，至少 12 个字符。"/></label>
    <div className="labPills">{(Object.keys(roles) as Grounding['role'][]).map(k=><button key={k} aria-pressed={role===k} onClick={()=>kind(k)}>{roles[k]}</button>)}</div>
    <label className="labField">使用说明<textarea aria-label="依据说明" value={body} onChange={e=>{note(e.target.value);changed(true)}} rows={3} maxLength={5000} placeholder="它能支持哪项判断？适用条件和局限是什么？"/></label>
    <p className="labHint">保存时检查原句是否唯一、摘录是否在对应页。手稿不会被改写。</p>
   </>}
   {error}
  </div>
 </Sheet>
}
