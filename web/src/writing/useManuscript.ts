import {useEffect,useRef,useState} from 'react'
import {call,explain,notify,useStable} from '../bridge'
import {takeRecentDraft} from './recent'
import {onClose} from './closing'
import {hydrate,newDraft,newId,type Draft} from './document'
import {useDesk,lab} from '../lab/types'

type Change=Partial<Draft>|((d:Draft)=>Partial<Draft>)
export function useManuscript(){
 const workspace=useDesk()
 const firstOpen=useRef(true)
 const [collision,setCollision]=useState(false)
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
       if(explain(e).includes('另一处更新'))setCollision(true)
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
 const load=useStable(async(id?:string,first=false,section?:string,latex=false)=>{
   if(busy.current)return
   busy.current=true;switching(true)
   try{
     await flush()
     const recent=first?await takeRecentDraft():undefined
     const found=recent??(id?await call<{content:string;revision:number}>('draft',{id}):null)
     if(recent)id=recent.id
     const item=found?hydrate(id!,found.content):newDraft()
     if(section&&item.sections.some(s=>s.id===section))item.active=section
     if(latex&&item.active==='brief')item.active=item.sections[0].id
     setCollision(false)
     current.current=item;revision.current=found?.revision??0
     publish(item);dirty.current=!found;setState('已存本机');warn('')
     if(!found)await commit()
   }catch(e){warn(explain(e));notify(explain(e))}
   finally{switching(false);busy.current=false}
 })
 const remote=useStable(async()=>{
   const original=current.current
   if(!original||busy.current)return
   await queue.current.catch(()=>{})
   const rev=revision.current
   const saved=await call<{content:string;revision:number}>('draft',{id:original.id})
   if(!saved||saved.revision<=rev||busy.current||current.current?.id!==original.id||revision.current!==rev)return
   if(dirty.current||original!==current.current){
     setCollision(true);warn('本机已有更新。你正在编辑的文字仍保留，可另存一份并对照。')
     return
   }
   const next=hydrate(original.id,saved.content)
   if(next.sections.some(s=>s.id===original.active)||original.active==='brief')next.active=original.active
   current.current=next;revision.current=saved.revision
   publish(next);setState('已存本机');warn('');setCollision(false)
   notify('稿件已更新至第 '+saved.revision+' 版')
 })
 const saveCopy=useStable(async()=>{
   if(!current.current||busy.current)return
   clearTimeout(timer.current);busy.current=true;switching(true)
   try{
     await queue.current.catch(()=>{})
     const old=current.current
     const project=await lab<string>('locate',{id:old.id,type:'draft'})
     const item={...old,id:newId(),title:(old.title||'未命名稿件').slice(0,236)+' · 本地副本'}
     const saved=await call<{revision:number}>('saveDraft',{id:item.id,revision:0,content:JSON.stringify(item)})
     current.current=item;revision.current=saved.revision;dirty.current=false
     queue.current=Promise.resolve()
     setCollision(false);publish(item);warn('');setState('已存本机')
     if(project)await lab('assign',{project,draft:item.id})
     await workspace.refresh()
     notify('你输入的内容已另存。两份稿件均可从稿件列表打开。')
   }catch(e){warn(explain(e))}
   finally{switching(false);busy.current=false}
 })
 useEffect(()=>onClose(flush),[flush])
 useEffect(()=>{
   if(busy.current)return
   const target=workspace.pending
   if(!target&&!firstOpen.current)return
   firstOpen.current=false
   if(target){workspace.consume(target);void load(target.id,false,target.section,target.latex)}
   else void load(undefined,true)
 },[workspace.pending,loading,load,workspace.consume])
 useEffect(()=>{if(workspace.revision)void remote().catch(e=>notify(explain(e)))},[workspace.revision,remote])
 return {doc,current,edit,load,loading,state,error,flush,revision,collision,saveCopy,remote}
}
export type Editor=ReturnType<typeof useManuscript>
