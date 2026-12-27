import {useContext,useEffect,useMemo,useState} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,Check,FileText,MessagesSquare,Route,Split} from 'lucide-react'
import {Reading,readData,short,citation,sourceLink,type Edge} from '../catalog'
import type {Paper} from '../types'
import {call,explain,notify} from '../bridge'
import {useDesk,type Stop,type Trail} from './types'
import {prepareReader} from '../screens'
import './trail-map.css'

const number=(n:number)=>String(n).padStart(2,'0')
type Branch={id:string;paper?:Paper;stops:Stop[];name:string}
export function TrailMap({trail,papers,jump,disabled}:{trail:Trail;papers:Paper[];jump:(s:Stop)=>void;disabled:boolean}){
 const {catalog,initialEdges}=useContext(Reading)
 const {show,open,revision}=useDesk()
 const {route,steps}=trail
 const branches=useMemo(()=>{
   const groups=new Map<string,Branch>()
   for(const step of steps){
     let row=groups.get(step.paper)
     if(!row){
       const paper=papers.find(p=>p.id===step.paper&&!p.deletedAt)
       groups.set(step.paper,row={id:step.paper,paper,name:paper?short(paper,catalog):'暂缺原文',stops:[]})
     }
     row.stops.push(step)
   }
   return [...groups.values()]
 },[papers,steps,catalog])
 const [edges,update]=useState(initialEdges||[])
 const [selected,choose]=useState('')
 const [relation,point]=useState('')
 useEffect(()=>{
   let alive=true
   readData<Edge[]>('graph.edges',[]).then(v=>{if(alive&&Array.isArray(v))update(v)}).catch(()=>{})
   return ()=>{alive=false}
 },[revision])
 const next=steps.find(s=>s.available&&!s.completed)||steps[0]
 const current=branches.find(b=>b.id===(selected||next?.paper))||branches[0]
 if(!current)return null
 const byId=new Map(branches.map(b=>[b.id,b]))
 const relevant=edges.filter(e=>e.origin!=='candidate'&&byId.has(e.from)&&byId.has(e.to)&&(e.from===current.id||e.to===current.id))
 const other=(e:Edge)=>e.from===current.id?e.to:e.from
 const key=(e:Edge)=>e.kind+e.from+e.to+e.page
 const chosen=relevant.find(e=>key(e)===relation)??relevant[0]
 const url=current.paper?sourceLink(current.paper,catalog):''
 const selectedIndex=branches.indexOf(current)
 const rows=Math.ceil(branches.length/2)
 const height=Math.max(290,rows*87)
 const points=branches.map((b,i)=>{
   const right=i>=rows
   const n=right?branches.length-rows:rows
   const y=(i-(right?rows:0)+.5)*height/n
   return {b,y,right}
 })
 function select(id:string){choose(id);point('')}
 const from=chosen&&byId.get(chosen.from)
 const opposite=chosen&&byId.get(other(chosen))
 const left=current.stops.find(s=>s.available),right=opposite?.stops.find(s=>s.available)
 function compare(){
   if(left&&right&&chosen)show({view:'compare',left:left.paper,leftPage:chosen.from===left.paper&&chosen.page||left.page,
      right:right.paper,rightPage:chosen.from===right.paper&&chosen.page||right.page})
 }
 function ask(){
   show({view:'capture',seed:{kind:'question',paper:current.paper?.id,page:current.stops[0].page,
    title:('延伸阅读 · '+current.name).slice(0,160),quote:route.link,
    body:'请先用 paperlume_trails 查看这条路线和我的进度，核对最新实验中有收益的方向、对照、样本量、代价和未达到的目标。围绕当前这篇论文，查两三篇有直接关系的主会论文，沿参考文献回溯经典工作。按 DOI 和题名查重，核对原文与版本。每篇给一个中文阅读问题和 PDF 页码，将确认的引用与用于比较的方法分开。保留已有进度，扩展时另建路线。'}})
 }
 return <div className="trailMap">
   <section className="branchCanvas" aria-label="按论文分支的精读路线">
     <div className="branchLegend"><Route/>阅读顺序<span className="space"/>{branches.length} 篇 · {steps.length} 站</div>
     <div className="branchSpace" style={{height}}>
       <svg aria-hidden="true" preserveAspectRatio="none" viewBox={'0 0 1000 '+height}>
         {points.map(({b,y,right})=>{
           const x=right?638:362,mid=right?596:404
           return <path key={b.id} className={b===current?'chosen':b.stops.every(s=>s.completed)?'done':''}
            d={'M500 '+height/2+' C'+mid+' '+height/2+' '+mid+' '+y+' '+x+' '+y}/>
         })}
       </svg>
       <button className="branchCore" aria-label="定位下一阅读站" title="回到建议继续阅读的论文" onClick={()=>select(next.paper)}>
         <BookOpen/><b>{route.done} / {route.total}</b>
       </button>
       {points.map(({b,y,right})=><button key={b.id} className={'branchNode'+(right?' right':'')}
          aria-pressed={b===current} title={b.paper?.title||b.name} style={{top:y}} onClick={()=>select(b.id)}>
          <small>{b.stops.every(s=>s.completed)?<Check/>:<>第 {b.stops.map(s=>number(s.position)).join(' · ')} 站</>}
          <span className="space"/>{b.paper?.year}</small>
          <strong>{b.name}</strong>
       </button>)}
     </div>
     <div className="branchLabel">
       <button aria-label="上一篇论文" disabled={!selectedIndex} onClick={()=>select(branches[selectedIndex-1].id)}><ArrowLeft/></button>
       <span>选择论文，查看要读的页和关联工作</span>
       <button aria-label="下一篇论文" disabled={selectedIndex===branches.length-1} onClick={()=>select(branches[selectedIndex+1].id)}><ArrowRight/></button>
     </div>
   </section>
   <div className="branchNotes" key={current.id}>
     <header>
       <small>{current.paper?citation(current.paper):'原文不可用'}</small>
       <span className="space"/>
       {url&&<button onClick={()=>void call('link',{url}).catch(e=>notify(explain(e)))}>出版页<ArrowUpRight/></button>}
       {!route.archived&&current.paper&&<button onClick={ask}><MessagesSquare/>请 Codex 补读</button>}
     </header>
     <h3>{current.name}</h3>
     {current.paper?.title!==current.name&&<p className="branchTitle">{current.paper?.title}</p>}
     {current.stops.map(s=><button key={s.position} className="branchStop" disabled={!s.available||disabled}
       onPointerEnter={prepareReader} onClick={()=>jump(s)}>
       <span><FileText/>第 {s.page} 页 <strong>{s.heading.replace(/^\d+\s*·\s*/,'')}</strong><ArrowUpRight/></span>
       {s.question}
     </button>)}
     {chosen&&opposite&&<>
       <div className="branchCross">
         {(['cite','compare'] as const).map(kind=>{
            const links=relevant.filter(e=>e.kind===kind)
            if(!links.length)return null
            return <div key={kind} data-kind={kind}><span>{kind==='cite'?'引用':'对照'}</span>
              {links.map(e=><button key={key(e)} aria-pressed={chosen===e} onClick={()=>point(key(e))}>
               {kind==='cite'&&<em>{e.from===current.id?'引自':'被引于'}</em>}{byId.get(other(e))?.name}
              </button>)}
            </div>
         })}
       </div>
       <div className="branchBasis">
         <p>{chosen.basis}</p>
         <div>
          {chosen.kind==='cite'&&chosen.page&&from?.paper?.hasPdf&&<button disabled={disabled}
             onClick={()=>open(from.paper!,chosen.page)}>看引用处 · 第 {chosen.page} 页</button>}
          {left&&right&&<button disabled={disabled} onClick={compare}><Split/>并排对读</button>}
          <button onClick={()=>select(opposite.id)} title={opposite.name}>查看关联篇<ArrowRight/></button>
         </div>
       </div>
     </>}
     {catalog[current.id]?.summary&&<details className="branchMore" open={!chosen}>
       <summary>中文导读</summary><p>{catalog[current.id].summary}</p>
     </details>}
   </div>
 </div>
}
