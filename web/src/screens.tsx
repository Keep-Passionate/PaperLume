import {lazy, useRef, type ComponentType} from 'react'

// Preloading a chunk alone still leaves React.lazy with an asynchronous
// first render. Use an already loaded component in that case. Keep the same
// type for the lifetime of a mounted view so that local drafts survive.
function screen<P extends object>(factory:()=>Promise<{default:ComponentType<P>}>) {
 let ready:ComponentType<P>|undefined
 let job:ReturnType<typeof factory>|undefined
 const load=()=>job??=factory().then(module=>{ready=module.default;return module},error=>{job=undefined;throw error})
 const Deferred=lazy(load)
 function View(props:P){
   const Scene=useRef<ComponentType<P>>(ready??Deferred).current
   return <Scene {...props}/>
 }
 return {View,prepare:()=>{void load().catch(()=>{})}}
}
export const panelScreen=screen(()=>import('./lab/Panels'))
export const readerScreen=screen(()=>import('./Reader'))
export const deskScreen=screen(()=>import('./writing/WritingDesk'))
export const texScreen=screen(()=>import('./tex/TexPane'))
export function prepareTex(){
 texScreen.prepare()
 void import('./tex/parser').then(m=>m.preheat()).catch(()=>{})
}
export const graphScreen=screen(()=>import('./Relations'))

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
