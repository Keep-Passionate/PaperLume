import {useEffect,useRef,useState} from 'react'
import {call,explain,notify,useStable} from '../bridge'
import {takeRecentDraft} from './recent'
import {onClose} from './closing'
import {hydrate,newDraft,type Draft} from './document'

type Change=Partial<Draft>|((d:Draft)=>Partial<Draft>)
export function useManuscript(){
 const [doc,publish]=useState<Draft>(),[state,setState]=useState('正在打开'),[error,warn]=useState('')
 const [loading,switching]=useState(false),busy=useRef(false)
 const current=useRef<Draft|undefined>(undefined),revision=useRef(0),dirty=useRef(false),timer=useRef(0)
 const queue=useRef<Promise<void>>(Promise.resolve())
 const commit=useStable((checkpoint=''):Promise<void>=>{
   clearTimeout(timer.current)
   const item=current.current
   if(!item||!dirty.current)return queue.current
   dirty.current=false
   const run=queue.current.catch(()=>{}).then(async()=>{
     if(current.current?.id!==item.id)throw Error('切换稿件前有修改未保存。')
     const saved=await call<{revision:number}>('saveDraft',{id:item.id,revision:revision.current,checkpoint,content:JSON.stringify(item)})
     revision.current=saved.revision
     if(current.current===item){setState('已存本机');warn('')}
   }).catch(e=>{
     if(current.current?.id===item.id){
       if(current.current===item)dirty.current=true
       warn(explain(e));setState('保存失败')
     }
     throw e
   })
   queue.current=run
   return run
 })
 const flush=useStable(async()=>{do{await commit()}while(dirty.current)})
 const edit=useStable((delta:Change,checkpoint='')=>{
   const last=current.current
   if(!last||busy.current)return
   if(checkpoint&&dirty.current)void commit().catch(()=>{})
   const next={...last,...(typeof delta==='function'?delta(last):delta)}
   current.current=next;publish(next);dirty.current=true;setState('保存中')
   clearTimeout(timer.current)
   if(checkpoint)void commit(checkpoint).catch(e=>notify(explain(e)))
   else timer.current=window.setTimeout(()=>{void commit().catch(()=>{})},300)
 })
 const load=useStable(async(id?:string,first=false)=>{
   if(busy.current)return
   busy.current=true;switching(true)
   try{
     await flush()
     const recent=first?await takeRecentDraft():undefined
     const found=recent??(id?await call<{content:string;revision:number}>('draft',{id}):null)
     if(recent)id=recent.id
     const item=found?hydrate(id!,found.content):newDraft()
     current.current=item;revision.current=found?.revision??0
     publish(item);dirty.current=!found;setState('已存本机');warn('')
     if(!found)await commit()
   }catch(e){warn(explain(e));notify(explain(e))}
   finally{switching(false);busy.current=false}
 })
 useEffect(()=>{void load(undefined,true);return onClose(flush)},[flush,load])
 return {doc,current,edit,load,loading,state,error,flush}
}
export type Editor=ReturnType<typeof useManuscript>
