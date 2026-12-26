import {useEffect,useRef,type PointerEvent as ReactPointer} from 'react'
import {call,useStable,type Preferences} from '../bridge'
import {prepareReader} from '../screens'
import type {Paper} from '../types'

export const panelWidth=(saved:string)=>Math.max(310,Math.min(420,Number(saved)||innerWidth*.275))
export type PageIntent=(event:ReactPointer<HTMLElement>,paper?:Paper,page?:number)=>void

function expectedWidth(saved:string){
 const gutter=document.createElement('div')
 gutter.style.cssText='position:fixed;visibility:hidden;pointer-events:none;inset:0 auto auto 0;height:1px;overflow:auto;scrollbar-gutter:stable'
 gutter.style.width=(innerWidth-panelWidth(saved))+'px'
 document.body.append(gutter)
 const width=gutter.clientWidth
 gutter.remove()
 return width
}

// A single deliberate hover on a reading control can stage one small, local
// page. No recurring scan, remote request, progress update or extra window.
export function usePageIntent(prefs:Preferences,hidden:boolean,project?:string):PageIntent{
 const cancel=useRef<()=>void>(()=>{})
 const enabled=!hidden&&prefs.preloadPage!=='off'
 useEffect(()=>()=>cancel.current(),[enabled,project])
 return useStable<PageIntent>((event,paper,page)=>{
   cancel.current()
   if(!paper?.hasPdf||paper.deletedAt)return
   prepareReader()
   if(!enabled||event.pointerType!=='mouse'||event.buttons||paper.pages>100||document.hidden)return
   const button=event.currentTarget
   const dialog=button.closest('dialog')
   let done=false,idle=0,release:(()=>void)|undefined
   const valid=()=>!done&&!document.hidden&&button.isConnected&&button.matches(':hover')&&(dialog?dialog.open:!document.querySelector('dialog[open]'))
   const stage=async()=>{
     if(!valid())return
     const [allowed,engine]=await Promise.all([call<boolean>('mayStage',{paperId:paper.id}),import('../pdf/session')])
     if(!allowed||!valid())return
     release=engine.stageStop(paper.id,page||paper.page||1,expectedWidth(prefs.panelWidth))
   }
   const tick=window.setTimeout(()=>{
     if(valid())idle=requestIdleCallback(()=>{void stage().catch(()=>{})},{timeout:150})
   },button.tagName==='ARTICLE'?240:145)
   const stop=()=>{
     done=true
     clearTimeout(tick);cancelIdleCallback(idle)
     button.removeEventListener('pointerleave',stop)
     document.removeEventListener('visibilitychange',stop)
     window.removeEventListener('blur',stop)
     release?.()
     cancel.current=()=>{}
   }
   cancel.current=stop
   button.addEventListener('pointerleave',stop,{once:true})
   document.addEventListener('visibilitychange',stop,{once:true})
   window.addEventListener('blur',stop,{once:true})
 })
}
