import type {Edge} from '../catalog'
import type {Paper} from '../types'

// A compact, project-scoped view. Unconfirmed citation candidates are deliberately
// left out. Additional pins can be suggested without implying a relationship.
export function neighborhood(list:Paper[],edges:Edge[],focus:string){
 const papers=new Map(list.map(p=>[p.id,p]))
 const main=papers.get(focus)||list.find(p=>p.hasPdf)||list[0]
 if(!main)return {pins:[],connections:[]}
 const links=edges.filter(e=>e.origin!=='candidate'&&e.from!==e.to&&papers.has(e.from)&&papers.has(e.to))
 const compare=new Set<string>(),cite=new Set<string>(),later=new Set<string>()
 for(const e of links){
   if(e.from!==main.id&&e.to!==main.id)continue
   const other=e.from===main.id?e.to:e.from
   if(e.kind==='compare')compare.add(other)
   else if(e.from===main.id)cite.add(other)
   else later.add(other)
 }
 const pins=[main]
 const selected=new Set([main.id])
 const add=(matches?:(id:string)=>boolean)=>{
   if(pins.length>=4)return
   const row=list.find(v=>!selected.has(v.id)&&v.hasPdf&&(!matches||matches(v.id)))||
     list.find(v=>!selected.has(v.id)&&(!matches||matches(v.id)))
   if(row){selected.add(row.id);pins.push(row)}
 }
 add(id=>compare.has(id))
 add(id=>cite.has(id))
 add(id=>later.has(id))
 for(let k=0;k<3&&pins.length<4;k++)add(id=>compare.has(id)||cite.has(id)||later.has(id))
 for(let k=0;k<3&&pins.length<4;k++)add()
 const visited=new Set<string>()
 const connections:Edge[]=[]
 for(const edge of [...links.filter(e=>e.kind==='cite'),...links.filter(e=>e.kind==='compare')]){
   if(!selected.has(edge.from)||!selected.has(edge.to))continue
   const key=[edge.from,edge.to].sort().join('/')
   if(visited.has(key))continue
   visited.add(key);connections.push(edge)
 }
 return {pins,connections}
}

export type Point=readonly [number,number]
export function arc(a:Point,b:Point,bend:number){
 const x1=a[0]*10,y1=a[1]*4.8,x2=b[0]*10,y2=b[1]*4.8
 const cx=(x1+x2)/2+(y2-y1)*bend
 const cy=(y1+y2)/2-(x2-x1)*bend
 return 'M'+x1+' '+y1+' Q'+cx+' '+cy+' '+x2+' '+y2
}
