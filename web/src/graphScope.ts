import type {Paper} from './types'

export type ShelfEntry={project:string;paper:string}
export type FieldSet=Record<string,string>
export type FieldConflict={name:string;live:string;mine:string}
export function groupPapers(library:Paper[],members:ShelfEntry[]){
 const groups=new Map<string,Paper[]>([['*',library]])
 const all=new Map(library.map(p=>[p.id,p]))
 const count=new Map<string,number>()
 for(const entry of members){
   const p=all.get(entry.paper)
   if(!p)continue
   const list=groups.get(entry.project)||[]
   list.push(p)
   groups.set(entry.project,list)
   count.set(p.id,(count.get(p.id)||0)+1)
 }
 const shared=library.filter(p=>(count.get(p.id)||0)>1)
 if(shared.length)groups.set('&',shared)
 return groups
}

export function mergeFields(before:FieldSet,initial:FieldSet,latest:FieldSet,form:FieldSet){
 const fields={...latest}
 const conflicts:FieldConflict[]=[]
 for(const [key,v] of Object.entries(form)){
   if(v.replaceAll('\r\n','\n')===(initial[key]||'').replaceAll('\r\n','\n'))continue
   if(latest[key]!==before[key] && (latest[key]||'')!==v){
     conflicts.push({name:key,live:latest[key]||'',mine:v})
   }else fields[key]=v
 }
 return {fields,conflicts}
}

// Apply only this operation to a fresh snapshot when an import wins the race.
export async function saveCurrent<T>(read:()=>Promise<string>,save:(original:string,next:string)=>Promise<boolean>,
  empty:T, update:(current:T)=>T){
 for(let attempt=0;attempt<5;attempt++){
   const original=await read()
   const current:T=original?JSON.parse(original):empty
   const next=update(current)
   const payload=JSON.stringify(next)
   if(await save(original,payload))return next
 }
 throw Error('资料正在连续更新，已保留编辑内容。请稍后再次保存。')
}
