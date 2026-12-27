import {useEffect,useRef,useState} from 'react'
import {Copy,CopyPlus,RotateCcw,Square,X} from 'lucide-react'
import {call,copy,explain,start,useEvent,type Preferences} from '../bridge'
import type {PdfSelection} from '../pdf/PdfView'
import {Button} from '../ui'

// Mounted only by the Translate action on a deliberate selection. A search,
// page turn or automatic paper recommendation never requests a translation.
export function ExcerptTranslation({paper,selection,prefs,value,save,close}:{
 paper:string;selection:PdfSelection;prefs:Preferences;value?:string;save:(value:string)=>void;close:()=>void
}){
 const [partial,display]=useState(''),[error,warn]=useState(''),[busy,spin]=useState(false)
 const [cached,hit]=useState(false)
 const id=useRef(''),buffer=useRef(''),frame=useRef(0)
 useEvent<{job:string;part:string}>('delta',e=>{
   if(e.job!==id.current)return
   buffer.current+=e.part
   if(!frame.current)frame.current=requestAnimationFrame(()=>{frame.current=0;display(buffer.current)})
 })
 function stop(){
   const job=id.current
   id.current=''
   cancelAnimationFrame(frame.current);frame.current=0
   if(job)void call('cancel',{job}).catch(()=>{})
 }
 async function request(){
   if(id.current||value)return
   const {model,target,glossary}=prefs
   const job=start<{text:string;cached:boolean}>('translate',{paperId:paper,page:selection.page,text:selection.text,
      kind:'excerpt',model,target,glossary,cachedOnly:false})
   id.current=job.id;buffer.current='';display('');warn('');spin(true)
   try{
     const result=await job.promise
     if(job.id!==id.current)return
     if(!result.text)throw Error('没有收到译文，请重试。')
     save(result.text);hit(result.cached)
   }catch(e){
     if(job.id===id.current)warn(explain(e))
   }finally{
     if(job.id===id.current){
       id.current='';spin(false)
       cancelAnimationFrame(frame.current);frame.current=0
     }
   }
 }
 useEffect(()=>{void request();return stop},[])
 return <aside className="dualTranslation">
    <header><b>双语摘录 · 第 {selection.page} 页</b><small>{prefs.target}{cached?' · 已缓存':''}</small>
      <div className="space"/>
      {value&&<Button label="复制双语摘录" onClick={()=>copy(selection.text+'\n\n'+value)}><CopyPlus/></Button>}
      {busy?<Button label="停止翻译" onClick={()=>{stop();close()}}><Square/></Button>:
       value?<Button label="复制译文" onClick={()=>copy(value)}><Copy/></Button>:
       <Button label="重试翻译" onClick={()=>void request()}><RotateCcw/></Button>}
      <Button label="收起译文" onClick={close}><X/></Button>
    </header>
    <div className="dualLanguages">
      <p className="dualOriginal" dir="auto" aria-label="选段原文">{selection.text}</p>
      <p className={error?'error':'dualOutput'} dir="auto" aria-label="选段译文">{error||value||partial||'正在翻译选段…'}</p>
    </div>
 </aside>
}
