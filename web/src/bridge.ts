import {useCallback, useEffect, useRef} from 'react'
import type {Paper,Note} from './types'
import {exportInWorker} from './exchange/client'
import type {ExportFormat} from './exchange/export'

interface Host {
  postMessage(value:unknown):void
  postMessageWithAdditionalObjects(value:unknown,files:File[]):void
  addEventListener(type:'message',fn:(e:MessageEvent)=>void):void
}
export interface Info {root:string;keyAvailable:boolean;keySource?:'environment'|'session'|'local'|'file'|'none';maximized:boolean;version:string}
const host=(window as unknown as {chrome?:{webview?:Host}}).chrome?.webview
const pending=new Map<string,{resolve:(v:any)=>void;reject:(e:Error)=>void}>()
const bus=new EventTarget()
let serial=0
host?.addEventListener('message',event=>{
  const {id,result,error,evt}=event.data
  if(evt) {bus.dispatchEvent(new CustomEvent(evt,{detail:event.data}));return}
  const request=pending.get(id)
  if(!request)return
  pending.delete(id)
  if(error)request.reject(new Error(error))
  else request.resolve(result)
})
export function useEvent<T>(event:string,fn:(d:T)=>void){
  const latest=useRef(fn);latest.current=fn
  useEffect(()=>{
    const receive=(e:Event)=>latest.current((e as CustomEvent).detail)
    bus.addEventListener(event,receive)
    return ()=>bus.removeEventListener(event,receive)
  },[event])
}
export function useStable<T extends (...p:any[])=>any>(fn:T):T{
  const ref=useRef(fn);ref.current=fn
  return useCallback(((...args:any[])=>ref.current(...args)) as T,[])
}
export function start<T=unknown>(op:string,args:unknown={},files?:File[]){
  const id='r'+(++serial)
  const promise=new Promise<T>((resolve,reject)=>{
    if(!host) {reject(Error('请从 PaperLume 桌面程序启动。'));return}
    pending.set(id,{resolve,reject})
    try{
      if(files)host.postMessageWithAdditionalObjects({id,op,args},files)
      else host.postMessage({id,op,args})
    }catch(e){pending.delete(id);reject(e)}
  })
  return {id,promise,cancel:()=>call('cancel',{job:id})}
}
export function call<T=unknown>(op:string,args:unknown={}){return start<T>(op,args).promise}
export function notify(message:string){bus.dispatchEvent(new CustomEvent('notice',{detail:{message}}))}
export function explain(err:unknown){return err instanceof Error?err.message:String(err)}
window.addEventListener('unhandledrejection',e=>{e.preventDefault();notify(explain(e.reason))})
export async function copy(text:string){if(text){await call('copy',{text});notify('已复制到剪贴板')}}
export async function exportPapers(format:ExportFormat,papers:Paper[],selectedNotes?:Note[]){
  if(!papers.length){notify('请先选择文献');return}
  // A filtered notebook exports the visible subset, never every note from each matching paper.
  let notes:Note[]=[]
  if(format==='md'){
    const scope=new Set(papers.map(p=>p.id))
    const list=selectedNotes??await call<Note[]>('notes',papers.length===1?{paperId:papers[0].id}:{})
    notes=list.filter(n=>scope.has(n.paperId))
  }
  const text=await exportInWorker(format,papers,notes)
  if(await call('saveBib',{format,text}))notify(selectedNotes?'已导出 '+notes.length+' 条笔记':'已导出 '+papers.length+' 篇文献')
}
export const defaults={model:'gpt-6.3-astra',target:'简体中文',glossary:'',theme:'dark',motion:'auto',preloadPage:'intent',followPage:'on',density:'normal',view:'list'}
export const targets=['简体中文','繁體中文','English','日本語','한국어','Deutsch','Français']
export const colors=['#f4cf63','#7ddcae','#80c4fb','#c8a6f0','#ff998d']
export const statusText={read:'已读',unread:'未读',reading:'在读'}
export type Preferences=typeof defaults & Record<string,string>
export type Patch=(id:string,patch:Partial<Paper>,project?:string)=>Promise<Paper>
