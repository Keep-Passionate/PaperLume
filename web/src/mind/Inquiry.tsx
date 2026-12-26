import {useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {ArrowDownLeft,ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,ChevronLeft,ChevronRight,Columns2,Copy,FileSearch,Focus,GitBranch,MessagesSquare,Network,Scan,Route} from 'lucide-react'
import {Reading,citation,short,type Edge} from '../catalog'
import {panelScreen} from '../screens'
import {copy,explain,notify} from '../bridge'
import type {Paper} from '../types'
import {useDesk} from '../lab/types'
import type {ReadingCache} from './readingCache'
import {directions,directionName,inside,labelRelation,landmarks,neighborhood,originName,pairPages,projectPage,routeSteps,type Crossing,type Direction,type ReadingFocus} from './inquiryData'
import './inquiry.css'

const digits=(i:number)=>String(i).padStart(2,'0')
const firstLine=(s:string)=>s.replace(/\s+/g,' ').trim()
const motion=['M0 30 C35 30 34 2 69 2 S115 47 165 47 S227 16 280 16','M0 37 C30 37 46 12 77 12 S121 38 157 38 S225 3 281 3']

function Signature(){
 return <svg className="iqSignature" viewBox="0 0 280 62" aria-hidden="true" preserveAspectRatio="none">
  {motion.flatMap((d,j)=>Array.from({length:9},(_,i)=>
   <path d={d} key={i+10*j} transform={'translate(0 '+i*1.7+')'} opacity={.78-i*.068} fill="none" strokeWidth={j?.55:.75}/>
  ))}
 </svg>
}

type Row={id:string;keyline:string;title:string;sub?:string;selected:boolean;choose:()=>void}
function Branches({rows,side,heading,step,move,empty}:{rows:Row[];side:'left'|'right';heading:ReactNode;step:number;move:(n:number)=>void;empty:string}){
 const pages=Math.ceil(rows.length/5),at=Math.max(0,Math.min(step,pages-1))
 const visible=rows.slice(at*5,at*5+5)
 const height=100/Math.max(visible.length,1)
 const [hover,setHover]=useState('')
 return <section className={'iqArm '+side} aria-label={side==='left'?'本篇精读页':'项目相关文献'}>
  <div className="iqArmHead">{heading}</div>
  <div className="iqSlots" data-n={visible.length} onMouseLeave={()=>setHover('')}>
   <svg className="iqLines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {visible.map((row,i)=>{
     const y=height*(i+.5)
     const d='M0 '+y+' C45 '+y+' 41 50 100 50'
     return <g key={row.id} className={row.id===hover?'light':row.selected?'on':''}>
      <path d={d}/><path className="iqPulse" d={d}/>
     </g>
    })}
   </svg>
   {visible.map(row=><button type="button" key={row.id} className="iqNode" aria-pressed={row.selected} title={[row.title,row.sub].filter(Boolean).join('\n')}
     onMouseEnter={()=>setHover(row.id)} onFocus={()=>setHover(row.id)} onBlur={()=>setHover('')} onClick={row.choose}>
    <span className="iqToken">{row.keyline}</span>
    <span className="iqCopy"><b>{row.title}</b>{row.sub&&<small>{row.sub}</small>}</span><i/>
   </button>)}
   {!visible.length&&<p className="iqBlank">{empty}</p>}
  </div>
  <div className="iqPages">{pages>1&&<>
   <button aria-label={side==='left'?'上一组精读页':'上一组关联文献'} disabled={!at} onClick={()=>move(at-1)}><ChevronLeft/></button>
   <span>{digits(at+1)} / {digits(pages)}</span>
   <button aria-label={side==='left'?'下一组精读页':'下一组关联文献'} disabled={at===pages-1} onClick={()=>move(at+1)}><ChevronRight/></button>
  </>}</div>
 </section>
}

type Props={cache:ReadingCache;paper:Paper;current:number;close:()=>void;goTo:(n:number,text?:string)=>void;structure:()=>void}
export default function Inquiry({cache,paper,current,close,goTo,structure}:Props){
 const {active,overview,projectPapers,show,open}=useDesk()
 const {catalog,initialEdges}=useContext(Reading)
 const project=active!.id
 const pool=useMemo(()=>new Map(projectPapers.map(p=>[p.id,p])),[projectPapers])
 const [edges,connect]=useState<Edge[]>(()=>cache.edges()||initialEdges||[])
 const [loadError,fail]=useState('')
 const [path,remember]=useState<Crossing[]>([])
 const stack=path.map(c=>c.next.paper.id)
 const center=pool.get(stack.at(-1)||'')||paper
 const [side,choose]=useState<Direction>()
 const [focus,pick]=useState('')
 const [leftStep,left]=useState(0),[rightStep,right]=useState(0)
 const name=short(center,catalog)
 const root=paper.id===center.id
 const hint=overview?.questions?.[center.id]
 const stamp=[project,center.id,hint?.revision].join('/')
 const [data,receive]=useState<{stamp:string;cache:ReadingCache;brief?:ReadingFocus}>()
 const brief=cache.brief(center.id,hint?.revision)??(data?.stamp===stamp&&data.cache===cache?data.brief:undefined)
 const [anchor,mark]=useState<number>()
 const summary=useRef<HTMLDivElement>(null)
 useEffect(()=>{
   let alive=true
   void cache.links().then(list=>{if(alive){connect(list);fail('')}})
    .catch(e=>{if(alive)fail(explain(e))})
   return ()=>{alive=false}
 },[cache])
 useEffect(()=>{
   if(!hint||cache.brief(center.id,hint.revision))return
   let alive=true
   void cache.question(center.id,hint.revision)
     .then(brief=>{if(alive)receive({stamp,cache,brief})}).catch(e=>{if(alive)notify(explain(e))})
   return ()=>{alive=false}
 },[cache,stamp])
 useEffect(()=>{if(summary.current)summary.current.scrollTop=0},[focus,center.id])
 const branches=useMemo(()=>neighborhood(center.id,edges,pool),[center.id,edges,pool])
 const group=side||directions.find(d=>branches[d].length)||'out'
 const peers=branches[group]
 const peer=peers.find(t=>t.key===focus)
 const points=landmarks(center,catalog,brief)
 const point=points.find(j=>'p'+j.page===focus)
 const safe=brief&&!brief.stale&&inside(center,brief.page)?brief:undefined
 const here=point?.page??(peer?anchor:undefined)??safe?.page??(root?current:points[0]?.page)
 const source=peer?.direction==='in'?peer.paper:center
 const from=peer&&peer.direction!=='across'&&inside(source,peer.edge.page)?peer.edge.page:undefined
 const pair=peer?pairPages(center,peer,catalog,here):undefined
 const first=inside(center,here)?here:inside(center,1)?1:undefined
 const peerName=peer?short(peer.paper,catalog):''
 const title=peer?labelRelation(name,peer,peerName):point?'第 '+point.page+' 页 · '+name:hint?.question||catalog[center.id]?.headline||center.title
 const detail=peer?(peer.edge.basis||peer.paper.title):point?point.comment:brief?.why||catalog[center.id]?.focus?.[0]||center.title
 const quote=peer?(from?peer.edge.indexedQuote||peer.edge.quote:undefined):point?point.anchor:safe?.excerpt
 const target=peer&&from?source:center
 const position=peer&&from?from:first
 const link=(p:Paper,n?:number)=>projectPage(project,p,n)
 function jump(p:Paper,n?:number,text?:string){
   if(!p.hasPdf)return
   const page=inside(p,n)?n:1
   if(p.id===paper.id){goTo(page,text);return}
   close()
   open(p,page,undefined,undefined,text?{highlight:text}:undefined)
 }
 const crossing=peer?{from:center.id,next:peer,position:first}:undefined
 function update(next:Crossing[]){
   const restore=next.length<path.length?path[next.length]?.position:undefined
   remember(next);pick('');choose(undefined);left(0);right(0);mark(restore)
 }
 function drill(id:string){
   const index=stack.indexOf(id)
   if(id===paper.id)update([])
   else if(index>=0)update(path.slice(0,index+1))
   else if(crossing&&peer?.paper.id===id)update([...path,crossing])
 }
 function plan(){
   const proposed=crossing?[...path,crossing]:path
   const walk=proposed.filter(c=>pool.has(c.next.paper.id))
   if(walk.length!==proposed.length){notify('项目文献有变动，请从原文重新探索。');return}
   const steps=routeSteps(paper,walk,catalog,overview?.questions,crossing?undefined:first)
   if(!steps.length){notify('当前经过的文献没有可用的本地原文。');return}
   const end=peer?.paper||center
   const title=paper.id===end.id?short(paper,catalog)+' · 精读':short(paper,catalog)+' 与 '+short(end,catalog)
   const goal=hint?.question||active!.focus
   show({view:'plan',seed:{title:title.slice(0,108),goal:goal.slice(0,900),steps}})
 }
 function ask(){
   const body=['围绕「'+active!.title+'」核查这条研究问题。',title,detail,link(center,first)]
   if(peer&&pair){
     body.push(link(peer.paper,pair.rightPage))
     if(from&&source.id===center.id&&from!==first)body.push(link(source,from))
     if(from)body.push('待核查的出处见 '+short(source,catalog)+' 第 '+from+' 页。')
     if(peer.direction==='across')body.push('这是横向对照，请分清任务、数据、预算和评价口径。不要把对照当成引用。')
     else body.push('请检查文后条目和正文使用方式。区分直接引用、实际采用和待确认的关系。')
   }
   if(path.length)body.push('探索经过 '+[short(paper,catalog),...path.map(s=>short(s.next.paper,catalog))].join(' → ')+'。经过顺序仅供阅读导航。')
   if(brief?.caution)body.push('注意 '+brief.caution)
   body.push('请用中文说明论据、局限和可验证的下一步，附原文位置并回复到本条问题。保留稿件原文。')
   show({view:'capture',seed:{kind:'question',project,paper:target.id,page:position,quote:quote||'',title:title.slice(0,190),body:body.join('\n\n')}})
 }
 function outline(){
   const rows=['# '+name+' · '+active!.title,'',center.title,link(center,first)]
   if(hint)rows.push('',hint.question)
   if(brief)rows.push(brief.why,'留意 '+brief.caution)
   if(points.length)rows.push('','## 精读页',...points.map(p=>'- [第 '+p.page+' 页]('+link(center,p.page)+') '+firstLine(p.comment)))
   for(const d of directions)if(branches[d].length){
     rows.push('','## '+directionName[d])
     for(const x of branches[d]){
       const src=d==='in'?x.paper:center
       const located=d!=='across'&&inside(src,x.edge.page)
       rows.push('- '+labelRelation(name,x,short(x.paper,catalog))+' · '+originName[x.edge.origin]+
         (located?' · [出处 p.'+x.edge.page+']('+link(src,x.edge.page)+')':'')+'　'+firstLine(x.edge.basis||''))
     }
   }
   void copy(rows.join('\n')).catch(e=>notify(explain(e)))
 }
 const rows=points.map<Row>((j,i)=>({id:'p'+j.page+'-'+i,keyline:'P.'+j.page,title:j.comment,selected:point===j,choose:()=>{pick('p'+j.page);mark(j.page)}}))
 const others=peers.map<Row>(x=>({id:x.key,keyline:x.paper.year||'·',title:short(x.paper,catalog),sub:overview?.questions?.[x.paper.id]?.question||x.paper.title,selected:peer===x,choose:()=>pick(x.key)}))
 return <div className="iqView">
  <header className="iqHead">
   <span className="mm-title"><Network/>思维导图</span>
   <div className="iqTabs">
    <button aria-pressed="true">研究脉络</button>
    <button aria-pressed="false" title="打开原文目录、批注与手写节点" onClick={structure}>原文结构</button>
   </div>
   <div className="space"/>
   <button className="iqCommand" title="复制问题、精读页和关联文献为 Markdown" onClick={outline}><Copy/>复制提纲</button>
   <button className="iqCommand" onPointerEnter={panelScreen.prepare} onClick={plan}><Route/>规划路线</button>
   <button className="mm-head-btn mm-return" onClick={close}><ChevronLeft/>返回阅读</button>
  </header>
  <div className="iqBody">
   <nav className="iqTrail" aria-label="探索记录">
    <span><GitBranch/>{active!.title}</span>
    {stack.length>0&&<button onClick={()=>update(path.slice(0,-1))} aria-label="退回上一个中心"><ArrowLeft/></button>}
    {[paper.id,...stack].filter((_,i)=>i===0||i>stack.length-4).map(id=>{
     const p=pool.get(id)||paper
     return <button key={id} title={p.title} disabled={id===center.id} onClick={()=>drill(id)}><ChevronRight/>{short(p,catalog)}</button>
    })}
    <div className="space"/>
    <span className="iqLegend">项目内 · {points.length} 个精读页 · {directions.reduce((n,d)=>n+branches[d].length,0)} 条关系</span>
   </nav>
   <div className="iqMap" key={center.id} data-side={group}>
    <Branches side="left" heading={<><BookOpen/>精读顺序<small>{digits(rows.length)}</small></>}
      rows={rows} step={leftStep} move={left} empty={center.hasPdf?'此文还没有精读位置':'已收录题录，等待补充全文'}/>
    <div className="iqHub">
     <button className="iqCore" aria-pressed={!peer&&!point} onClick={()=>{pick('');mark(undefined)}} title={center.title}>
      <span className="iqCoreTop"><Scan/>{citation(center)}</span>
      <Signature/>
      <b>{name}</b>
      <span className="iqQuestion">{hint?.question||catalog[center.id]?.headline||center.title}</span>
      <span className="iqCaption">{center.hasPdf?center.pages+' 页':'题录'}<i/>{hint?'项目导读':'研究问题'}</span>
     </button>
    </div>
    <Branches side="right" rows={others} step={rightStep} move={right} empty={loadError||'本项目还没有这类关系'}
      heading={directions.map(d=><button key={d} aria-pressed={d===group} title={directionName[d]+' · '+branches[d].length+' 条'}
       disabled={!branches[d].length} onClick={()=>{choose(d);pick(branches[d][0]?.key||'');right(0)}}>
       {directionName[d]}<small>{branches[d].length}</small>
      </button>)}/>
   </div>
   <section className="iqDetails" aria-label="研究节点详情">
    <div className="iqDetailsText" ref={summary} aria-live="polite">
     <div className="iqTag">{peer?<>{peer.direction==='in'?<ArrowDownLeft/>:peer.direction==='out'?<ArrowUpRight/>:<Columns2/>}
      {directionName[peer.direction]}<i/>{originName[peer.edge.origin]}{from&&<><i/>{short(source,catalog)} · 第 {from} 页</>}</>
      :<><FileSearch/>{point?'精读提示':hint?'项目导读':'这篇论文'}{!point&&safe&&<><i/>从第 {safe.page} 页读起</>}</>}</div>
     <h2>{title}</h2>
     <p>{detail}</p>
     {!point&&!peer&&brief&&<p className="iqCaution"><strong>留意</strong>{brief.caution}</p>}
     {peer&&from&&quote&&<q>{quote}</q>}
     {!peer&&brief?.stale&&<p role="alert">原文件已变化，导读定位需要重新核对。</p>}
    </div>
    <div className="iqTools">
     {peer?<><div className="iqActions">
        <button className="primary" onClick={()=>drill(peer.paper.id)}><Focus/>设为中心</button>
        {pair&&center.hasPdf&&peer.paper.hasPdf&&<button className="secondary" onClick={()=>show({view:'compare',...pair})} title={name+' P.'+pair.leftPage+' · '+peerName+' P.'+pair.rightPage}><Columns2/>并排对读</button>}
      </div>
      {from?<button className="iqCommand" onClick={()=>jump(source,from,quote)}><BookOpen/>核对引用页<ArrowUpRight/></button>:
       peer.paper.hasPdf&&<button className="iqCommand" onClick={()=>jump(peer.paper,pair?.rightPage)}><BookOpen/>打开关联原文<ArrowUpRight/></button>}
     </>:first&&<button className="primary" onClick={()=>jump(center,first,quote)}><BookOpen/>阅读第 {first} 页<ArrowUpRight/></button>}
     <button className="iqCommand" onClick={ask}><MessagesSquare/>请 Codex 核查</button>
    </div>
   </section>
  </div>
 </div>
}
