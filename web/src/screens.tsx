import {useLayoutEffect,useState,type ComponentType,type ReactNode} from 'react'
import {Loader2} from 'lucide-react'

// Resolve a local view as soon as its module arrives. A nested Suspense
// fallback can keep the previous placeholder onscreen after the code is ready.
// Coalesce concurrent loads without retaining a dismissed window's callbacks.
export function screen<P extends object>(factory:()=>Promise<{default:ComponentType<P>}>,waiting:ReactNode=null) {
 let ready:ComponentType<P>|undefined
 let job:ReturnType<typeof factory>|undefined
 const load=()=>job??=factory().then(module=>{ready=module.default;return module},error=>{job=undefined;throw error})
 function View(props:P){
   const [state,publish]=useState<{view?:ComponentType<P>;failed?:unknown}>(()=>({view:ready}))
   const Scene=state.view
   useLayoutEffect(()=>{
     if(Scene)return
     let live=true
     void load().then(m=>{if(live)publish({view:m.default})},failed=>{if(live)publish({failed})})
     return ()=>{live=false}
   },[Scene])
   if('failed' in state)throw state.failed
   return Scene?<Scene {...props}/>:waiting
 }
 return {View,prepare:()=>{void load().catch(()=>{})}}
}
const opening=(title:string)=><div className="boot"><Loader2 className="spin"/>{title}</div>
export const panelScreen=screen(()=>import('./lab/Panels'),<div className="toast"><Loader2 className="spin"/>正在打开</div>)
export const readerScreen=screen(()=>import('./Reader'),opening('正在打开论文'))
export const deskScreen=screen(()=>import('./writing/WritingDesk'),opening('正在打开稿件'))
export const graphScreen=screen(()=>import('./Relations'),opening('正在打开关系图'))
export const texScreen=screen(()=>import('./tex/TexPane'),<aside className="texWaiting"><Loader2 className="spin"/>载入排版工具</aside>)
export function prepareTex(){
 texScreen.prepare()
 void import('./tex/parser').then(m=>m.preheat()).catch(()=>{})
}


let engine:typeof import('./pdf/session')|undefined
export function prepareReader(){
 readerScreen.prepare()
 void import('./pdf/session').then(m=>{engine=m;return m.warmPdf()}).catch(()=>{})
}
export function beginReading(id:string,page:number){
 // The parser can work in parallel with mounting the reader. Only run in
 // response to a verified open action, never by inspecting library rows.
 if(engine)engine.beginPdf('https://papers.paperlume.invalid/'+id+'.pdf',page)
}
