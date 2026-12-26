import { createRoot } from 'react-dom/client'
import { PdfView } from './pdf/PdfView'
import { PdfSession, warmPdf } from './pdf/session'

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
Object.assign(window,{openFixture:open,releaseFixture:()=>app.render(null),warmPdf})
