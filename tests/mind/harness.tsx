import {createRoot} from 'react-dom/client'
import {PdfSession} from './pdf/session'
import './app.css'
import './reader.css'

const params=new URLSearchParams(location.search)
const storage=new Map()
const listeners=[]
const receipt={closed:false,nav:null,loaded:[],messages:[]}
Object.assign(window,{receipt,storage})
window.chrome.webview={
  addEventListener(_:string,fn:Function){ listeners.push(fn) },
  postMessage({id,op,args}){
    receipt.messages.push(op)
    if (op==='setting') storage.set(args.key,args.value)
    else if (op!=='getSetting') throw Error('Unknown '+op)
    const result=op==='setting'?true:params.has('bad')?'{':storage.get(args.key)||''
    queueMicrotask(()=>listeners.forEach(fn=>fn({data:{id,result}})))
  }
}
const root=createRoot(document.getElementById('root')!)
async function main(){
  const {default:MindMap}=await import('./mind/MindMap')
  const doc=new PdfSession('/fixture.pdf')
  const paper={id:'sample',title:'Reading Across Sources: A Guide to Multi-Hop Evidence',authors:'PaperLume',year:'2026',venue:'Reading Lab',abstract:''}
  const outline=params.has('plain')?[]:await doc.outline()
  const pages=(await doc.document).numPages
  const notes=params.has('marks')?[{id:'mark',text:'The first edition appeared in 2018.',comment:'核实版本与年份',page:2}]:[]
  const getText=async(page:number)=>{
    receipt.loaded.push(page)
    return (await doc.text(page)).text
  }
  function render(key:number){
    root.render(<MindMap key={key} paper={paper} pages={pages} notes={notes} outline={outline} getText={getText}
      close={()=>receipt.closed=true} goTo={(page,note)=>receipt.nav={page,note:note?.id}}/>)
  }
  Object.assign(window,{render})
  render(1)
}
main()
