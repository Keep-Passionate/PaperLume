import { createRoot } from 'react-dom/client'
import { PdfView } from './pdf/PdfView'
import { PdfSession, warmPdf } from './pdf/session'
import { nextFrame } from './pdf/frame'

const host=document.getElementById('root')!
const app=createRoot(host)
let sample:Record<string,number>={}
let start=0
function stamp(name:string){
  sample[name]??=Math.round((performance.now()-start)*10)/10
}
for (const key of ['page','text','outline'] as const) {
  const original=PdfSession.prototype[key]
  PdfSession.prototype[key]=async function(...args){
    if (args[0]===1 || key==='outline') stamp(key+'Start')
    const result=await original.apply(this,args)
    if (args[0]===1 || key==='outline') stamp(key+'Done')
    return result
  }
}
let iteration=0
function open(){
  sample={}
  start=performance.now()
  return new Promise((resolve,reject)=>{
    let completed=false
    const observer=new MutationObserver(()=>{
      if (host.querySelector('[data-page="1"] canvas')) stamp('canvas')
      if (host.querySelector('[data-page="1"] [data-run]')) stamp('textLayer')
      if (sample.textLayer && sample.canvas && !completed) {
        completed=true
        observer.disconnect()
        requestAnimationFrame(()=>{
          stamp('nextFrame')
          resolve({...sample})
        })
      }
    })
    observer.observe(host,{childList:true,subtree:true})
    app.render(<PdfView key={++iteration} url="/fixture.pdf" initialPage={1} notes={[]} zoom="width"
      onPage={()=>stamp('pageShown')} onReady={()=>stamp('ready')} onSelect={()=>{}} onNote={()=>{}}
      onError={reject}/>)
  })
}
async function verifyPaintTransfer(){
 const file=new PdfSession('/fixture.pdf')
 try {
   const page=await file.page(1)
   const small=nextFrame(page,740,1)!
   const large=nextFrame(page,950,1.25)!
   file.stageFrame(page,small)
   if(file.claimFrame(large.key,()=>false))throw Error('Mismatched dimensions')
   const transfer=file.claimFrame(small.key,()=>true)
   if(!transfer||file.claimFrame(small.key,()=>true))throw Error('Paint needs exactly one owner')
   await transfer.done
   if(file.takeFrame(small.key))throw Error('Already handed to the viewer')
   if(transfer.canvas.width!==small.width||transfer.canvas.height!==small.height)throw Error('Wrong raster')
   transfer.canvas.width=0
   file.stageFrame(page,large)
   if(file.claimFrame(small.key,()=>true)||file.claimFrame(large.key,()=>true))throw Error('Stale size survived a resize')
   return true
 } finally {file.dispose()}
}
Object.assign(window,{openFixture:open,releaseFixture:()=>app.render(null),warmPdf,verifyPaintTransfer})
