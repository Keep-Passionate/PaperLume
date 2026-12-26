import type {Paper} from '../types'
import type {Edge} from '../catalog'

export function comparisonLink(project:string,left:string,a:number,right:string,b:number){
 return 'paperlume://project/'+project+'/compare/'+left+'/'+a+'/'+right+'/'+b
}

export function closestPaper(left:string,items:Paper[],edges:Edge[]){
 const candidates=new Set(items.filter(p=>p.id!==left&&p.hasPdf).map(p=>p.id))
 let partner='',best=0
 for(const e of edges){
    if(e.origin==='candidate')continue
    const other=e.from===left?e.to:e.to===left?e.from:''
    const score=e.kind==='cite'&&e.origin==='verified'?4:e.kind==='compare'?3:2
    if(candidates.has(other)&&score>best){partner=other;best=score}
 }
 return items.find(p=>p.id===partner)||items.find(p=>candidates.has(p.id))
}

export type LocalLink={item:Paper;page?:number;other?:Paper;otherPage?:number}
export function localLinks(input:string,project:string,local:Map<string,Paper>){
 // Keep anything outside the current project's scope as plain text.
 const content:(string|LocalLink)[]=[]
 const tokens=input.matchAll(/paperlume:\/\/(?:project\/([a-z][a-z0-9_-]{0,47})\/)?(?:paper\/([a-f0-9]{32})(?:\?page=([1-9]\d{0,5}))?|compare\/([a-f0-9]{32})\/([1-9]\d{0,5})\/([a-f0-9]{32})\/([1-9]\d{0,5}))(?![a-zA-Z0-9_?/#&%-])/g)
 let offset=0
 for(const t of tokens){
   if(t[1]&&t[1]!==project)continue
   const item=local.get(t[2]||t[4]),page=Number(t[3]||t[5])||undefined
   if(!item||item.deletedAt||page&&(!item.hasPdf||page>item.pages))continue
   const other=local.get(t[6]),otherPage=Number(t[7])||undefined
   if(t[4]&&(!t[1]||!other?.hasPdf||other.deletedAt||other.id===item.id||!otherPage||otherPage>other.pages))continue
   content.push(input.slice(offset,t.index),{item,page,other,otherPage})
   offset=t.index+t[0].length
   if(content.length>=100)break
 }
 content.push(input.slice(offset))
 return content
}
