import type {Origin} from './article'
import type {Rect} from '../types'

export type Spot=Rect&{line:number;page:number}
export type Mark={page:number;rects:Rect[]}
export function sourceTarget(origins:Origin[],spots:Spot[],id:string,row:number){
 const section=origins.find(o=>o.id===id)
 if(!section||row<1)return
 const line=section.start+row-1
 if(line>section.end)return
 let best=5,target=0
 for(const box of spots){
   if(box.line<section.start||box.line>section.end)continue
   const distance=Math.abs(box.line-line)
   if(distance<best){best=distance;target=box.line;if(!best)break}
 }
 if(!target)return
 const hits=spots.filter(b=>b.line===target).sort((a,b)=>a.page-b.page||a.y-b.y||a.x-b.x||b.w-a.w)
 const first=hits[0]
 const rects:Rect[]=[]
 for(const b of hits){
   if(b.page!==first.page||b.y-first.y>.27||rects.length===14)break
   if(rects.some(r=>r.x<=b.x+.001&&r.x+r.w>=b.x+b.w-.001&&Math.abs(r.y-b.y)<.006))continue
   rects.push({x:b.x,y:b.y,w:b.w,h:b.h})
 }
 return {page:first.page,rects}
}
export function proofTarget(origins:Origin[],spots:Spot[],page:number,x:number,y:number){
 let best=.019,line=0
 for(const s of spots){
   if(s.page!==page)continue
   const dx=Math.max(0,s.x-x,x-s.x-s.w),dy=Math.max(0,s.y-y,y-s.y-s.h)
   if(dx>.012||dy>.017)continue
   const distance=dx*.72+dy+Math.abs(y-s.y-s.h*.5)*.08+s.w*.0001
   if(distance>=best)continue
   const section=origins.find(o=>s.line>=o.start&&s.line<=o.end)
   if(!section)continue
   best=distance
   line=s.line
 }
 return line
}
