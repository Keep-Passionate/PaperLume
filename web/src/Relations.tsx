import {useState,useEffect,useContext,useRef,useMemo} from 'react'
import {ArrowLeft,ArrowUpRight,BookOpen,Check,ChevronDown,ChevronRight,Compass,ExternalLink,GitFork,Link2,Loader2,Network,Plus,Search,Table2,X} from 'lucide-react'
import type {Paper} from './types'
import {Reading,readData,short,sourceLink,citation,type Edge} from './catalog'
import {Button,Modal,Select} from './ui'
import {call,notify,explain} from './bridge'
import NetworkMap from './NetworkMap'
import './graph.css'

interface Props {papers:Paper[];focus:string;set:(s:string)=>void;open:(p:Paper,page?:number)=>void;startIds?:string[]}
type Criteria=Record<string,Record<string,string>>
const dimensions=['研究问题','方法与证据单元','对照基线','数据与指标','成本与局限']
const edgeId=(e:Edge)=>e.kind==='compare'?[e.from,e.to].sort().join('.'):[e.from,e.to].join('>')
const opposite=(e:Edge,id:string)=>e.from===id?e.to:e.from
function readOrigin(e:Edge){return {verified:'已核对原文',curated:'阅读建议',manual:'手动关联',candidate:'待核实'}[e.origin]}

// The host stores a whole graph value per key. Serialize edits across screen remounts
// and apply each to the latest committed value, including other recently confirmed edges.
let graphWrites:Promise<void>=Promise.resolve()
function revise<T>(key:string,empty:T,update:(current:T)=>T){
  const result=graphWrites.then(async()=>{
    const next=update(await readData<T>(key,empty))
    await call('setting',{key,value:JSON.stringify(next)})
    return next
  })
  graphWrites=result.then(()=>{},()=>{})
  return result
}
export default function Relations({papers,focus,set,open,startIds}:Props){
 const {catalog}=useContext(Reading)
 const [links,setLinks]=useState<Edge[]>([]),[criteria,changeCriteria]=useState<Criteria>({})
 const [mode,change]=useState<'cite'|'compare'|'network'>(startIds?.length?'compare':'cite')
 const [choose,toggle]=useState(false),[add,creating]=useState(false),[discover,browse]=useState(false),[pending,start]=useState(false)
 const [editing,edit]=useState<Paper|null>(null),[other,pick]=useState(''),[basis,write]=useState(''),[page,locate]=useState('')
 const [kind,define]=useState('cite'),[q,search]=useState(''),[candidates,show]=useState<Edge[]>([]),[error,warn]=useState('')
 const [extra,select]=useState<string[]>(startIds?.slice(1,4)||[]),[remove,ask]=useState<Edge|null>(null)
 const [history,trace]=useState<string[]>([]),[highlight,mark]=useState('')
 const [ready,load]=useState(false)
 const [saving,setSaving]=useState<string[]>([]),[editingBusy,setEditingBusy]=useState(false)
 const cards=useRef<HTMLDivElement>(null)
 const byId=useMemo(()=>new Map(papers.map(p=>[p.id,p])),[papers])
 const p=byId.get(focus)||papers[0]
 const id=p?.id
 const name=(p:Paper)=>short(p,catalog)
 const active=links.filter(e=>(e.from===id||e.to===id)&&byId.has(e.from)&&byId.has(e.to))
 const refs=active.filter(e=>e.kind==='cite'),comp=active.filter(e=>e.kind==='compare')
 const cited=refs.filter(e=>e.from===id),citing=refs.filter(e=>e.to===id)
 const selected=[p,...extra.map(k=>byId.get(k)!).filter(Boolean)].filter(Boolean)
 const results=useMemo(()=>{
   if(!choose&&!add)return []
   const term=q.trim().toLowerCase()
   if(!term)return papers
   return papers.filter(it=>[it.title,it.authors,...it.tags,short(it,catalog)].join(' ').toLowerCase().includes(term))
 },[papers,catalog,q,choose,add])
 const catalogEntry=catalog[id]
 const peers=(id:string,all:Edge[])=>all.filter(e=>e.kind==='compare'&&(e.from===id||e.to===id)).map(e=>opposite(e,id)).filter(i=>byId.has(i))
 useEffect(()=>{
   graphWrites.then(()=>Promise.all([readData<Edge[]>('graph.edges',[]),readData<Criteria>('graph.criteria',{})])).then(([edges,data])=>{
    setLinks(edges);changeCriteria(data);load(true)
    if(!startIds?.length)select(peers(id,edges).slice(0,3))
   }).catch(err=>warn(explain(err)))
 },[])
 useEffect(()=>{if(ready){select(peers(id,links).slice(0,3));mark('')}},[id])
 function step(next:string,remember=true){
   if(id!==next){if(remember)trace(old=>[...old.slice(-15),id]);set(next)}
   toggle(false);search('');cards.current?.scrollTo(0,0)
 }
 async function persist(e:Edge,remove=false){
   const key=edgeId(e)
   if(saving.includes(key))return false
   setSaving(current=>[...current,key]);warn('')
   try{
     const next=await revise<Edge[]>('graph.edges',[],current=>{
       if(remove)return current.filter(v=>edgeId(v)!==key)
       if(current.some(v=>edgeId(v)===key))throw Error('这条关系已经存在。')
       return [...current,e]
     })
     setLinks(next)
     return true
   }catch(err){warn(explain(err));return false}
   finally{setSaving(current=>current.filter(k=>k!==key))}
 }
 async function save(e:Edge){
   if(e.from===e.to||!e.from||!e.to){warn('请选择两篇不同的论文。');return}
   if(!await persist(e))return
   if(add)creating(false)
   show(old=>old.filter(t=>edgeId(t)!==edgeId(e)))
   if(e.kind==='compare')select(current=>[opposite(e,id),...current.filter(i=>i!==opposite(e,id))].slice(0,3))
   if(mode!=='network')change(e.kind)
   notify('已保存论文关系')
 }
 function form(){
   pick('');write('');define(mode==='network'?'cite':mode);locate('');warn('');search('');creating(true)
 }
 async function discoverLinks(){
   start(true);browse(true);warn('');show([])
   try{
     const r=await call<Edge[]>('discover',{paperId:id})
     show(r.filter(e=>!links.some(l=>edgeId(e)===edgeId(l))&&byId.has(e.from)&&byId.has(e.to)))
   }catch(err){warn(explain(err))}finally{start(false)}
 }
 function list(selecting:boolean){
   return <>
     <div className="search"><Search/><input autoFocus placeholder="查找文献标题、作者或标签" value={q} onChange={e=>search(e.target.value)}/></div>
     <div className="selectPapers">{results.filter(t=>!selecting||t.id!==id).slice(0,120).map(t=>
       <button key={t.id} className={(selecting?other===t.id:id===t.id)?'on':''} onClick={()=>selecting?pick(t.id):step(t.id)}><span><b>{name(t)}</b><small>{t.title}</small></span>{(selecting?other===t.id:id===t.id)&&<Check/>}</button>)}
      {!results.length&&<p className="hint">没有找到相关论文</p>}</div>
    </>
 }
 function lane(edges:Edge[],out:boolean){
   const n=Math.max(1,edges.length)
   return <div className={'lane '+(out?'before':'after')}>
    <div className="laneLabel">{out?'引用的前序文献':'引用这篇的文献'} <small>{edges.length}</small></div>
    <div className="nodeList" style={{gridTemplateColumns:'repeat('+n+',190px)'}}>
      {edges.length?edges.map(e=>{
       const t=byId.get(opposite(e,id))!
       return <button key={edgeId(e)} className={'node '+(highlight===edgeId(e)?'lit':'')} onMouseEnter={()=>mark(edgeId(e))} onMouseLeave={()=>mark('')} onClick={()=>step(t.id)} title={t.title}>
          <span>{citation(t)}</span><b>{name(t)}</b><small>{t.hasPdf?'PDF':'题录'}{e.page?' · 引用页 '+e.page:''}</small>
       </button>
      }):<div className="node vacant">{out?'尚未关联参考文献':'暂无库内后续引用'}</div>}
    </div>
   </div>
 }
 function connector(edges:Edge[],out:boolean,max:number){
   const h=56,w=max*210
   return <svg className="edges" height={h} width={w} aria-hidden="true">
     <defs><marker id={'arrow'+Number(out)} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7" fill="var(--accent)"/></marker></defs>
     {edges.map((e,i)=>{
       const x=w/2+210*(i-(edges.length-1)/2),a=out?w/2:x,b=out?x:w/2
       return <path key={edgeId(e)} d={'M'+a+' 56 C'+a+' 26 '+b+' 30 '+b+' 2'} markerEnd={'url(#arrow'+Number(out)+')'} className={highlight===edgeId(e)?'lit':''}/>
     })}
   </svg>
 }
 function source(p:Paper){
  const url=sourceLink(p,catalog)
  return <div className="buttonRow">
    <button className="secondary" onClick={()=>open(p)}><BookOpen/>{p.hasPdf?'打开论文':'查看题录'}</button>
    {url&&<Button label="查看论文来源" onClick={()=>call('link',{url})}><ExternalLink/></Button>}
  </div>
 }
 function evidence(e:Edge){
  const other=byId.get(opposite(e,id))!
  return <div className={'evidence '+(highlight===edgeId(e)?'lit':'')} key={edgeId(e)} onMouseEnter={()=>mark(edgeId(e))} onMouseLeave={()=>mark('')}>
    <div><b>{name(byId.get(e.from)!)} {e.kind==='cite'?'→':'↔'} {name(byId.get(e.to)!)}</b><div className="space"/><Button label="解除关联" onClick={()=>{warn('');ask(e)}}><X/></Button></div>
    <p>{e.basis}</p>{e.quote&&<blockquote>{e.quote}</blockquote>}
    <div><small>{readOrigin(e)}</small>
    {!!e.page&&<button className="link" onClick={()=>open(byId.get(e.from)!,e.page)}>第 {e.page} 页<ArrowUpRight/></button>}
    <div className="space"/><button className="link" onClick={()=>step(other.id)}>转到此文<ChevronRight/></button></div>
  </div>
 }
 const max=Math.max(1,cited.length,citing.length)
 useEffect(()=>{const el=cards.current;if(el&&mode==='cite')el.scrollLeft=Math.max(0,(el.scrollWidth-el.clientWidth)/2)},[id,max,mode,ready])
 if(!p)return <div className="empty"><Network/>先导入论文，再建立引用与对照关系。</div>
 if(!ready)return <div className="empty">{error||<><Loader2 className="spin"/>读取本地关系</>}</div>
 return <div className="relations">
  <div className="relationTop"><h1>文献关系</h1>
    <div className="space"/><button className="secondary" onClick={discoverLinks}><Compass/>发现引用</button><button className="primary" onClick={form}><Link2/>添加关系</button>
  </div>
  <div className="relationNav">
   <Button label="返回上一节点" disabled={!history.length} onClick={()=>{step(history.at(-1)!,false);trace(history.slice(0,-1))}}><ArrowLeft/></Button>
   <button className="pickFocus" onClick={()=>{search('');toggle(true)}}><span>{name(p)}</span><ChevronDown/></button>
   <div className="space"/>
   <div className="seg" role="group" aria-label="关系视图">
    <button className={mode==='cite'?'selected':''} aria-pressed={mode==='cite'} onClick={()=>change('cite')}><GitFork/>纵向引用</button>
    <button className={mode==='compare'?'selected':''} aria-pressed={mode==='compare'} onClick={()=>change('compare')}><Table2/>横向对照</button>
    <button className={mode==='network'?'selected':''} aria-pressed={mode==='network'} onClick={()=>change('network')}><Network/>全库图谱</button>
   </div>
  </div>
  {mode==='network'?<NetworkMap papers={papers} edges={links} current={p} select={step}
    follow={()=>change('cite')} read={()=>open(p)}/>:mode==='cite'?<div className="flowView">
    <div className="graphCanvas" ref={cards}>
     <div key={id} className="diagram" style={{minWidth:max*210+44}}>
      {lane(cited,true)}{connector(cited,true,max)}
      <button className="central" onClick={()=>open(p)} title={p.title}><small>{citation(p)} · 当前论文</small><b>{name(p)}</b><span>{p.title}</span></button>
      {connector(citing,false,max)}
      <div className="bottomNodes">{lane(citing,false)}</div>
     </div>
     <div className="legend">箭头从引用方指向被引方 · 点击节点沿链追踪</div>
    </div>
    <div className="rightRail">
     <h3>引用依据 <small>{refs.length}</small></h3>
     <p className="hint">只显示本地文献之间已确认的关系。可点页码核对引用原文。</p>
     {refs.map(evidence)}
     {!refs.length&&<button className="secondary" onClick={discoverLinks}>从本地全文发现候选</button>}
     <h3>横向对照 <small>{comp.length}</small></h3>
     {comp.map(evidence)}
     {catalogEntry&&<><h3>收录依据</h3><p className="hint">{catalogEntry.provenance}</p>{source(p)}</>}
    </div>
  </div>:<div className="compareView">
   <div className="compareList"><span>选入对照</span>{papers.filter(t=>t.id!==id).sort((a,b)=>Number(comp.some(e=>opposite(e,id)===b.id))-Number(comp.some(e=>opposite(e,id)===a.id))).map(t=>
    <button key={t.id} title={t.title} className={extra.includes(t.id)?'on':''} onClick={()=>{if(!extra.includes(t.id)&&extra.length>=3){notify('最多同时对照四篇，请先移除一篇。');return}select(extra.includes(t.id)?extra.filter(i=>i!==t.id):[...extra,t.id])}}>{extra.includes(t.id)?<Check/>:<Plus/>}{name(t)}</button>)}</div>
   <div className="matrix"><table><thead><tr><th>比较维度</th>{selected.map(t=><th key={t.id}><b>{name(t)}</b><small>{citation(t)}</small></th>)}</tr></thead>
    <tbody>{['论文',...dimensions,'精读定位','对照理由','来源'].map((k,i)=><tr key={k}><th>{k}</th>{selected.map(t=>{
     const guide=catalog[t.id]
     const auto=[t.title,'',t.abstract,'','','']
     const relation=comp.find(e=>opposite(e,id)===t.id)
     return <td key={t.id}>{i===0?<>{t.title}<div>{source(t)}</div></>:i===6?guide?.jumps?.length?guide.jumps.map(j=><button key={j.page+j.comment} onClick={()=>open(t,j.page)}><b>P{j.page}</b>{j.comment}</button>):'暂无定位':i===7?(t.id===id?'当前参照论文':relation?.basis||'临时选择，尚无关联说明'):i===8?<>{guide?.provenance||'本地导入'}<button className="link" onClick={()=>{warn('');edit(t)}}>编辑比较笔记</button></>:
      <button className="criterion" title="点击编辑" onClick={()=>{warn('');edit(t)}}>{(criteria[t.id]?.[k]??auto[i])||<small>＋ 补充记录</small>}</button>}</td>
    })}</tr>)}</tbody></table>
   </div>
  </div>}
  {choose&&<Modal title="选择中心论文" close={()=>toggle(false)}><div className="dialogBody">{list(false)}</div></Modal>}
  {add&&<Modal title="添加文献关系" close={()=>{if(!saving.length)creating(false)}} wide>
    <div className="dialogBody">
     <div className="field"><b>{name(p)}</b><Select label="关系类型" value={kind} options={{cite:'引用了 ↓',cited:'被下方论文引用',compare:'和下方论文横向对照'}} onChange={define}/></div>
     {list(true)}
     <label className="field">关系依据<textarea value={basis} rows={2} onChange={e=>write(e.target.value)} placeholder="记录引用上下文或可比的方法、实验和局限"/></label>
     {kind!=='compare'&&<label className="field">引用方的 PDF 页码（选填）<input type="number" min="1" value={page} onChange={e=>locate(e.target.value)}/></label>}
     {error&&<div className="error">{error}</div>}
    </div><div className="actions"><button className="secondary" disabled={!!saving.length} onClick={()=>creating(false)}>取消</button><button className="primary" disabled={!!saving.length||!other||!basis.trim()} onClick={()=>{
      const from=kind==='cited'?other:id,to=kind==='cited'?id:other
      if(kind!=='compare'&&page&&(!Number.isInteger(+page)||+page<1||+page>(byId.get(from)?.pages||Infinity))){warn('请填写引用方有效的 PDF 页码。');return}
      void save({from,to,kind:kind==='compare'?'compare':'cite',origin:'manual',basis:basis.trim(),page:kind!=='compare'&&page?Number(page):undefined})
     }}>保存关系</button></div></Modal>}
  {discover&&<Modal title="发现引用" close={()=>{if(!saving.length)browse(false)}} wide><div className="dialogBody">
    <p className="hint">仅在本地正文的参考文献部分匹配完整题名。分栏、跨页或扫描件可能漏检。请核对候选原文后再确认。</p>
    {pending?<Loader2 className="spin"/>:!candidates.length?<p>当前没有待确认的新匹配。</p>:candidates.map(e=><div className="candidate" key={edgeId(e)}><b>{name(byId.get(e.from)!)} → {name(byId.get(e.to)!)}</b>
      <button className="link" disabled={!!saving.length} onClick={()=>{browse(false);open(byId.get(e.from)!,e.page)}}>查看第 {e.page} 页</button>
      <button className="secondary" disabled={saving.includes(edgeId(e))} onClick={()=>save({...e,origin:'manual',basis:'本地文献题名匹配，经手动确认。'})}>{saving.includes(edgeId(e))?'保存中…':'确认关系'}</button></div>)}
     {error&&<p className="error">{error}</p>}
  </div></Modal>}
  {remove&&<Modal title="解除这条关系？" close={()=>{if(!saving.length)ask(null)}}><p className="dialogBody">只移除连线，保留论文、批注和比较笔记。</p>{error&&<p className="error">{error}</p>}<div className="actions"><button className="secondary" disabled={!!saving.length} onClick={()=>ask(null)}>取消</button><button className="primary remove" disabled={!!saving.length} onClick={async()=>{if(await persist(remove,true))ask(null)}}>解除关联</button></div></Modal>}
  {editing&&<Modal title={'比较笔记 · '+name(editing)} close={()=>{if(!editingBusy){edit(null);warn('')}}} wide><form onSubmit={async e=>{
    e.preventDefault()
    if(editingBusy)return
    const values=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>
    setEditingBusy(true);warn('')
    try{
      const next=await revise<Criteria>('graph.criteria',{},current=>({...current,[editing.id]:values}))
      changeCriteria(next);edit(null)
    }catch(err){warn(explain(err))}finally{setEditingBusy(false)}
  }}><div className="dialogBody">{dimensions.map((k,i)=><label key={k} className="field">{k}<textarea readOnly={editingBusy} name={k} rows={3} defaultValue={criteria[editing.id]?.[k]??(i===1?editing.abstract:'')}/></label>)}</div>{error&&<p className="error">{error}</p>}<div className="actions"><button className="primary" disabled={editingBusy}>保存比较笔记</button></div></form></Modal>}
 </div>
}
