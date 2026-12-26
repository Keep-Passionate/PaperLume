import type {PDFPageProxy} from 'pdfjs-dist'
import {GAP} from './layout'

// A prepared frame is usable only at the same physical dimensions. The visible
// page and the next reading stop have exactly the same sizing and transform.
export function frameFor(page:PDFPageProxy,scale:number,dpr:number){
  const viewport=page.getViewport({scale})
  const device=Math.min(dpr,8192/Math.max(viewport.width,viewport.height),Math.sqrt(9_000_000/(viewport.width*viewport.height)))
  const width=Math.max(1,Math.floor(viewport.width*device)),height=Math.max(1,Math.floor(viewport.height*device))
  const key=[page.pageNumber,width,height].join('/')
  return {width,height,viewport,key}
}

export function drawFrame(page:PDFPageProxy,frame:ReturnType<typeof frameFor>,foreground:()=>boolean){
  const {width,height,viewport}=frame
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  const task=page.render({viewport,canvas,transform:[width/viewport.width,0,0,height/viewport.height,0,0]})
  let animation=0,stopped=false
  task.onContinue=(resume:()=>void)=>{
    if(stopped)return
    // PDF.js display rendering already schedules resume() on the next
    // animation frame. A second wait here halves visible-page throughput.
    // Only yield the extra frame to deprioritize offscreen work.
    if(foreground())resume()
    else animation=requestAnimationFrame(()=>{
      if(!stopped)resume()
    })
  }
  function cancel(){
    stopped=true
    cancelAnimationFrame(animation)
    task.cancel()
  }
  return {canvas,cancel,done:task.promise}
}

export function nextFrame(page:PDFPageProxy,clientWidth:number,dpr:number){
  const width=page.getViewport({scale:1}).width
  if(!Number.isFinite(width)||width<1||clientWidth<=2*GAP)return
  const frame=frameFor(page,(clientWidth-2*GAP)/width,dpr)
  if(!Number.isFinite(frame.height)||frame.width*frame.height>4_000_000)return
  return frame
}
