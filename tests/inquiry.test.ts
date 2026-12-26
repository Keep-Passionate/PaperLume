import {expect,it} from '../web/node_modules/vitest'
import type {Paper} from '../web/src/types'
import type {Catalog,Edge} from '../web/src/catalog'
import {inside,neighborhood,landmarks,pairPages,projectPage,labelRelation,routeSteps} from '../web/src/mind/inquiryData'
const paper=(id:string,pages=18)=>({id,title:id,hasPdf:pages>0,pages,deletedAt:''} as Paper)
const a=paper('alpha'),b=paper('beta'),c=paper('gamma',0),d={...paper('archive'),deletedAt:'2026'}
const pool=new Map([a,b,c,d].map(p=>[p.id,p]))
const link:Edge={from:a.id,to:b.id,kind:'cite',origin:'verified',page:11,basis:'bibliography'}
const cross:Edge={...link,from:b.id,to:a.id,kind:'compare',origin:'curated'}
const meta:Edge={...link,to:c.id}
const cat={alpha:{code:'A',jumps:[{page:2,comment:'start'},{page:6,comment:'compare'}]},beta:{code:'B',jumps:[{page:8,comment:'result'}]}} as unknown as Catalog
const all=[link,cross,meta]
const x=neighborhood(a.id,all,pool),y=neighborhood(b.id,all,pool)
const brief={question:'why',why:'context',caution:'unverified',page:3,excerpt:'raw',stale:false,revision:1}
it('uses only live project papers and deduplicates each direction independently',()=>{
 const peers=neighborhood(a.id,[...all,link,{...link,to:'gamma'},{...link,to:'archive'},{...link,to:'other'},{...link,to:a.id}],pool)
 expect(peers.out.map(t=>t.paper.id)).toEqual(['beta','gamma'])
 expect(peers.across.map(t=>t.paper.id)).toEqual(['beta'])
 expect(peers.in).toHaveLength(0)
})
it('keeps the citing page on its own paper on either side',()=>{
 expect(pairPages(a,x.out[0],cat,2)).toEqual({left:'alpha',leftPage:11,right:'beta',rightPage:8})
 expect(pairPages(b,y.in[0],cat,6)).toEqual({left:'beta',leftPage:6,right:'alpha',rightPage:11})
 expect(labelRelation('B',y.in[0],'A')).toEqual('A 引用 B')
})
it('never labels a comparison as a citation or copies its page to a viewer',()=>{
 expect(pairPages(a,x.across[0],cat,6)).toMatchObject({leftPage:6,rightPage:8})
 expect(labelRelation('A',x.across[0],'B')).toEqual('A 与 B 对照')
})
it('distinguishes proposed links from known citations',()=>{
 const r=neighborhood(b.id,[{...link,origin:'candidate',page:400}],pool)
 expect(labelRelation('B',r.in[0],'A')).toContain('可能引用')
 expect(pairPages(b,r.in[0],cat,7).rightPage).toBe(2)
})
it('rejects missing, deleted pages, fractions and out-of-range pages',()=>{
 for(const p of [NaN,-1,.5,0,19,undefined])expect(inside(a,p)).toBe(false)
 expect(inside(c,1)).toBe(false)
 expect(inside(a,18)).toBe(true)
})
it('deduplicates the brief with page anchors and drops stale quotes',()=>{
 expect(landmarks(a,cat,brief).map(p=>p.page)).toEqual([3,2,6])
 expect(landmarks(a,cat,{...brief,page:6})).toHaveLength(2)
 expect(landmarks(a,cat,{...brief,page:6})[1].anchor).toBe('raw')
 expect(landmarks(a,cat,{...brief,page:6,stale:true})[1].anchor).toBeUndefined()
 expect(landmarks(c,cat,brief)).toEqual([])
})
it('keeps deep links scoped to their project and validates the page',()=>{
 expect(projectPage('project-a',a,4)).toBe('paperlume://project/project-a/paper/alpha?page=4')
 expect(projectPage('project-b',a,99)).toBe('paperlume://paper/alpha')
})
it('projects an editable walk in reading order, including the citing page',()=>{
 const rows=routeSteps(a,[{from:a.id,next:x.out[0],position:2}],cat)
 expect(rows.map(p=>[p.paper,p.page])).toEqual([['alpha',2],['alpha',11],['beta',8]])
 expect(rows[1].question).toContain('bibliography')
})
it('handles incoming links, repeated papers and a return to the original page',()=>{
 const rows=routeSteps(b,[{from:b.id,next:y.in[0],position:8},{from:a.id,next:x.across[0],position:2}],cat)
 expect(rows.map(p=>[p.paper,p.page])).toEqual([['beta',8],['alpha',11],['alpha',2]])
 expect(rows.at(-1)?.question).toContain('对照')
})
it('skips papers without a local document and does not fabricate citations',()=>{
 const rows=routeSteps(a,[{from:a.id,next:x.out[1],position:2}],cat)
 expect(rows.map(p=>p.paper)).toEqual(['alpha','alpha'])
 expect(routeSteps(c,[],cat)).toEqual([])
 expect(routeSteps(a,[{from:a.id,next:x.across[0]}],cat).map(s=>s.page)).toEqual([2,8])
})
