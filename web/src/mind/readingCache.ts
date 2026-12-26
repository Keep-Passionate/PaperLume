import {readData,type Edge} from '../catalog'
import {lab} from '../lab/types'
import type {ReadingFocus} from './inquiryData'

// An open reader owns one cache. A workspace change, paper change or
// project change discards it. Never consult the model or poll for updates.
export function readingCache(project:string){
 let edges:Edge[]|undefined,loading:Promise<Edge[]>|undefined
 const brief=new Map<string,ReadingFocus>()
 const pending=new Map<string,Promise<ReadingFocus|undefined>>()
 function links(){
   if(edges)return Promise.resolve(edges)
   return loading??=readData<Edge[]>('graph.edges',[]).then(list=>edges=list).finally(()=>{loading=undefined})
 }
 function question(paper:string,revision:number){
   const key=paper+'/'+revision
   const ready=brief.get(key)
   if(ready)return Promise.resolve(ready)
   const current=pending.get(key)
   if(current)return current
   const job=lab<{brief?:ReadingFocus}>('readingBrief',{project,paper}).then(data=>{
     if(data.brief?.revision===revision)brief.set(key,data.brief)
     return data.brief
   }).finally(()=>pending.delete(key))
   pending.set(key,job)
   return job
 }
 function prepare(paper:string,revision?:number){
   if(!project)return
   void links().catch(()=>{})
   if(revision)void question(paper,revision).catch(()=>{})
 }
 return {links,question,prepare,edges:()=>edges,brief:(paper:string,revision?:number)=>brief.get(paper+'/'+revision)}
}
export type ReadingCache=ReturnType<typeof readingCache>
