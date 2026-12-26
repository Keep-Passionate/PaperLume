import {type RefObject,useEffect,useRef} from 'react'
import {notify,useStable} from '../bridge'
import type {Section} from '../writing/document'
import {labelLocation,sectionTokens,type Role,type Token} from './tokens'
import type {NativeField,NativeRange} from './caret'

type Props={
 source:RefObject<HTMLTextAreaElement|null>;sections:Section[];slots:ReadonlyMap<string,unknown>
 text:string;jump:(id:string,line:number)=>void;lookup:(key:string)=>void
}
export function SourceLinks({source,text,sections,slots,jump,lookup}:Props){
 const schedule=useRef(()=>{})
 const parse=useStable((el:HTMLTextAreaElement)=>sectionTokens(el.value,el.selectionStart,slots))
 const follow=useStable((el:HTMLTextAreaElement)=>{
   const at=el.selectionStart
   const hit=parse(el).find(t=>t.hit&&t.from<=at&&at<=t.to)?.hit
   if(!hit)return false
   if(hit.mode==='paper')lookup(hit.key)
   else{
      const target=labelLocation(sections,hit.key)
      if(!target)notify('还没有为 '+hit.key+' 设置标签。')
      else if(target==='duplicate')notify('存在多个同名标签，请先区分。')
      else jump(target.id,target.line)
   }
   return true
 })
 useEffect(()=>{
    const el=source.current as NativeField|null
    if(!el)return
    const supported=typeof el.createValueRange==='function'&&!!CSS.highlights&&typeof Highlight==='function'
    let task=0,busy=false,lastAt=0
    const groups=new Set<Role>()
    const ranges:NativeRange[]=[]
    let last:Token[]=[]
    const clear=()=>{
       for(const role of groups)CSS.highlights.delete('pl-'+role)
       for(const range of ranges)range.disconnect()
       ranges.length=0;groups.clear();last=[]
    }
    function paint(){
      task=0
      if(!el||busy||!el.isConnected||!el.createValueRange)return
      lastAt=el.selectionStart
      const rows=parse(el)
      if(last.length===rows.length&&rows.every((r,i)=>r.role===last[i].role&&
          r.from===ranges[i].startOffset&&r.to===ranges[i].endOffset))return
      clear()
      try{
         const grouped=new Map<Role,NativeRange[]>()
         for(const t of rows){
            const r=el.createValueRange(t.from,t.to)
            ranges.push(r)
            const parts=grouped.get(t.role)||[]
            parts.push(r);grouped.set(t.role,parts)
         }
         for(const [role,parts] of grouped){
            groups.add(role)
            CSS.highlights.set('pl-'+role,new Highlight(...parts))
         }
         last=rows
      }catch{clear()}
    }
    const refresh=()=>{
      if(!supported||task||busy)return
      task=requestIdleCallback(paint,{timeout:110})
    }
    const start=()=>{busy=true}
    const end=()=>{busy=false;refresh()}
    const move=()=>{
      if(el.value.length>40000&&Math.abs(lastAt-el.selectionStart)>4600)refresh()
    }
    const click=(e:MouseEvent)=>{
      if(!busy&&!e.defaultPrevented&&(e.ctrlKey||e.metaKey)&&e.button===0)follow(el)
    }
    const key=(e:KeyboardEvent)=>{
      if(!busy&&!e.isComposing&&!e.defaultPrevented&&e.key==='F12'&&follow(el)){
         e.preventDefault();e.stopPropagation()
      }
    }
    el.addEventListener('compositionstart',start)
    el.addEventListener('compositionend',end)
    el.addEventListener('keydown',key)
    el.addEventListener('click',click)
    el.addEventListener('selectionchange',move)
    schedule.current=refresh
    return ()=>{
       schedule.current=()=>{}
       if(task)cancelIdleCallback(task)
       clear()
       el.removeEventListener('compositionstart',start)
       el.removeEventListener('compositionend',end)
       el.removeEventListener('keydown',key)
       el.removeEventListener('click',click)
       el.removeEventListener('selectionchange',move)
    }
 },[source,follow,parse])
 useEffect(()=>schedule.current(),[text,slots])
 return null
}
