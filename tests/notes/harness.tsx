/** Synthetic native bridge. It accepts no API or network operations. */
import {createRoot} from 'react-dom/client'
import './app.css'
const A='a'.repeat(32),B='b'.repeat(32)
const id='1'.repeat(32)
const original={id,paperId:A,page:1,comment:'原始批注',text:'Original source',color:'#f4cf63',rects:[],createdAt:'2026-01-01T00:00:00Z'}
const receipt={notes:[original],settings:{},messages:[],pages:[],fail:false,saveDelay:0,writeDelay:0,failSave:false,seq:2}
const listeners=[]
Object.assign(window,{A,B,receipt})
window.chrome.webview={
  addEventListener(_:string,fn:Function){listeners.push(fn)},
  postMessage({id,op,args}){
    receipt.messages.push(op)
    const wait=op==='saveNote'?receipt.saveDelay:op==='setting'?receipt.writeDelay:0
    const fail=op==='setting'&&receipt.fail || op==='saveNote'&&receipt.failSave
    const reply=(value:any)=>listeners.forEach(fn=>fn({data:{id,...value}}))
    setTimeout(()=>{
      if (fail) {reply({error:'模拟磁盘写入失败'});return}
      let result
      switch(op) {
        case 'notes':
          result=receipt.notes.filter(n=>n.paperId===args.paperId).map(n=>({...n}))
          break
        case 'saveNote': {
          const n={...args.note}
          if(!n.id){n.id=String(receipt.seq++).padStart(32,'0');n.createdAt=new Date().toISOString()}
          receipt.notes=[...receipt.notes.filter(prev=>prev.id!==n.id),n]
          result={...n}
          break
        }
        case 'removeNote':receipt.notes=receipt.notes.filter(n=>n.id!==args.id);result=true;break
        case 'getSetting':result=receipt.settings[args.key]||'';break
        case 'setting':receipt.settings[args.key]=args.value;result=true;break
        case 'translationHistory':result=[{id:1,page:1,preview:'演示译文',model:'demo',kind:'excerpt',date:new Date().toISOString()}];break
        case 'translationPair':result={page:1,text:'source',output:'演示译文',model:'demo',target:'简体中文'};break
        default:throw Error('Unexpected operation '+op)
      }
      reply({result})
    },wait)
  }
}

const root=createRoot(document.getElementById('root')!)
document.getElementById('root')!.style.display='block'
async function main(){
  const [{default:Reader},{Reading},{defaults},{flushDrafts}]=await Promise.all([
    import('./Reader'),import('./catalog'),import('./bridge'),import('./useNoteDrafts'),
  ])
  function back(){root.render(<div id="library">离开阅读器</div>)}
  const patch=async(id,change)=>{
    if(change.page)receipt.pages.push(change.page)
    return {id,...change}
  }
  const open=(id,note?)=>{
    const paper={id,title:'Reading Across Sources: A Guide to Multi-Hop Evidence',authors:'PaperLume',year:'2026',
      venue:'Reading Lab',abstract:'',page:1,pages:3,status:'reading'}
    root.render(<Reading.Provider value={{catalog:{},graph:back}}>
      <Reader key={id} paper={paper} route={{id,note}} info={{}} prefs={defaults} patch={patch}
        show={()=>{}} setPref={async()=>{}} back={back}/>
    </Reading.Provider>)
  }
  Object.assign(window,{showPaper:open,flushDrafts})
  open(A)
}
main()
