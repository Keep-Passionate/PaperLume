import type {Catalog,Edge,Jump} from '../catalog'
import type {Paper} from '../types'

export const directions=['out','in','across'] as const
export type Direction=typeof directions[number]
export const directionName={out:'本篇引用',in:'引用本篇',across:'横向对照'}
export const originName={verified:'已核对出处',candidate:'待核实',manual:'手动关联',curated:'整理对照'}
export type Neighbor={paper:Paper;edge:Edge;direction:Direction;key:string}
export type ReadingFocus={question:string;why:string;caution:string;excerpt:string;stale:boolean;page:number;revision:number}
export type Landmark=Jump & {anchor?:string}
export type Grouped=Record<Direction,Neighbor[]>

export function inside(paper:Paper,n?:number):n is number {
  return paper.hasPdf&&n!==undefined&&Number.isInteger(n)&&n>0&&n<=paper.pages
}

export function neighborhood(id:string,edges:Edge[],papers:Map<string,Paper>):Grouped {
  const result:Grouped={out:[],in:[],across:[]}
  const seen=new Set<string>()
  for(const e of edges){
    if((e.from!==id&&e.to!==id)||e.from===e.to)continue
    const paper=papers.get(e.from===id?e.to:e.from)
    if(!paper||paper.deletedAt)continue
    const direction=e.kind==='compare'?'across':e.from===id?'out':'in'
    const key=direction+'/'+paper.id
    if(seen.has(key))continue
    seen.add(key)
    result[direction].push({paper,direction,key,edge:e})
  }
  return result
}

export function landmarks(paper:Paper,catalog:Catalog,brief?:ReadingFocus){
  const out:Landmark[]=[]
  const anchor=brief&&!brief.stale&&inside(paper,brief.page)?brief:undefined
  for(const jump of catalog[paper.id]?.jumps||[]){
    if(!inside(paper,jump.page))continue
    out.push({...jump,anchor:anchor?.page===jump.page?anchor.excerpt:undefined})
  }
  if(anchor&&!out.some(s=>s.page===anchor.page))out.unshift({page:anchor.page,comment:anchor.question,anchor:anchor.excerpt})
  return out
}

// The page recorded on a citation belongs to the citing paper. Never reuse
// that number for its target, or as the source for a horizontal comparison.
export function pairPages(center:Paper,peer:Neighbor,catalog:Catalog,here?:number){
  const {paper,direction,edge}=peer
  const first=(p:Paper)=>catalog[p.id]?.jumps?.find(j=>inside(p,j.page))?.page??1
  const leftPage=direction==='out'&&inside(center,edge.page)?edge.page:inside(center,here)?here:first(center)
  const rightPage=direction==='in'&&inside(paper,edge.page)?edge.page:first(paper)
  return {left:center.id,leftPage,right:paper.id,rightPage}
}

export function labelRelation(name:string,peer:Neighbor,other:string){
  if(peer.direction==='across')return name+' 与 '+other+' 对照'
  const verb=peer.edge.origin==='candidate'?' 可能引用 ':' 引用 '
  return peer.direction==='in'?other+verb+name:name+verb+other
}
export function projectPage(project:string,p:Paper,n?:number){
  return inside(p,n)?'paperlume://project/'+project+'/paper/'+p.id+'?page='+n:'paperlume://paper/'+p.id
}

export type Crossing={from:string;next:Neighbor;position?:number}
type RequestPage={paper:string;page:number;heading:string;question:string}
export function routeSteps(start:Paper,path:Crossing[],catalog:Catalog,questions:Record<string,{question:string}>={},finalPage?:number){
  const steps:RequestPage[]=[]
  const code=(p:Paper)=>catalog[p.id]?.code||p.title
  function add(p:Paper,page:number|undefined,reason?:string){
    if(!inside(p,page)||steps.length===30)return
    const jump=catalog[p.id]?.jumps?.find(j=>j.page===page)
    const heading=(code(p)+' · 第 '+page+' 页').slice(0,130)
    const question=[...new Set([questions[p.id]?.question,jump?.comment,reason].filter(Boolean))].join('\n')||'本页的哪个结果能支持这个问题？有哪些尚未排除的解释？'
    const known=steps.find(s=>s.paper===p.id&&s.page===page)
    if(known){
      if(reason&&!known.question.includes(reason))known.question=(known.question+'\n'+reason).slice(0,1200)
      return
    }
    steps.push({paper:p.id,page,heading,question:question.slice(0,1200)})
  }
  const first=(p:Paper)=>catalog[p.id]?.jumps?.find(j=>inside(p,j.page))?.page??1
  let center=start
  for(const {from,next,position} of path){
    if(from!==center.id)break
    const {edge,direction,paper}=next
    const relation=labelRelation(code(center),next,code(paper))
    const why=relation+'。'+(edge.basis||'请对照两文的任务设置。')
    add(center,inside(center,position)?position:first(center),direction==='across'?why:undefined)
    if(direction==='out')add(center,edge.page,why)
    if(direction==='in')add(paper,edge.page,why)
    add(paper,first(paper),direction==='across'?why:undefined)
    center=paper
  }
  if(inside(center,finalPage))add(center,finalPage)
  if(!steps.length)add(center,first(center))
  return steps
}
