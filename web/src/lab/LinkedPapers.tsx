import {useContext,useMemo} from 'react'
import {ArrowUpRight,FileText,Columns2} from 'lucide-react'
import {Reading,citation,short} from '../catalog'
import type {Paper} from '../types'
import {localLinks} from './pair'
import {useDesk,type ReviewPanel} from './types'

export function pairedPapers(value:string|undefined,papers:Paper[]){
 const entries=(value||'').trim().split(/\n\n/g)
 if(entries.length<2||entries.length>4)return
 const rows:Paper[]=[]
 for(const entry of entries){
   const match=/^[^\r\n]{1,230}\npaperlume:\/\/paper\/([a-f0-9]{32})$/.exec(entry)
   const p=match&&papers.find(t=>!t.deletedAt&&t.id===match[1])
   if(!p)return
   rows.push(p)
 }
 return rows
}
export function Paired({items,preview=false,restore,body}:{items:Paper[];preview?:boolean;restore?:ReviewPanel;body?:string}){
 const {catalog}=useContext(Reading)
 const {open,show,overview}=useDesk()
 const readable=!preview&&items.length===2&&items[0].id!==items[1].id&&items.every(t=>t.hasPdf&&overview?.papers.includes(t.id))
 const pair=readable&&body&&overview?localLinks(body,overview.project.id,new Map(items.map(t=>[t.id,t]))).find(t=>typeof t!=='string'&&!!t.other):undefined
 const pages=pair&&typeof pair!=='string'?new Map([[pair.item.id,pair.page],[pair.other!.id,pair.otherPage]]):undefined
 return <div className="pairedRefs" aria-label="对照论文">
  {items.map((t,i)=><button key={t.id+i} disabled={preview} type="button" title={t.title} onClick={()=>open(t,pages?.get(t.id),undefined,restore)}>
   <span>{i+1}</span><b>{short(t,catalog)}</b>
   <small>{pages?'第 '+pages.get(t.id)+' 页':citation(t)}</small>{!preview&&<ArrowUpRight/>}
  </button>)}
  {readable&&!pages&&<button onClick={()=>show({view:'compare',left:items[0].id,right:items[1].id,restore})}><Columns2/>并排读这两篇原文</button>}
 </div>
}

// Inline links are only active for papers already available in this project.
// The text around the links is rendered as plain text, including untrusted markup.
export function LinkedText({value,papers,restore}:{value:string;papers:Paper[];restore?:ReviewPanel}){
 const {catalog}=useContext(Reading)
 const {overview,open,show}=useDesk()
 const parts=useMemo(()=>{
   if(!overview||!value.includes('paperlume://'))return [value]
   const ids=new Set(overview.papers)
   const local=new Map(papers.filter(t=>ids.has(t.id)&&!t.deletedAt).map(t=>[t.id,t]))
   return localLinks(value,overview.project.id,local)
 },[overview,papers,value])
 return <>{parts.map((v,i)=>typeof v==='string'?v:v.other?
   <button key={i} type="button" className="inlinePaper pairedJump" title={v.item.title+' · '+v.other.title}
     onClick={()=>show({view:'compare',left:v.item.id,leftPage:v.page,right:v.other?.id,rightPage:v.otherPage,restore})}>
     <Columns2/>对读<span>{short(v.item,catalog)} · {v.page}　/　{short(v.other,catalog)} · {v.otherPage}</span><ArrowUpRight/>
   </button>:
   <button key={i} type="button" className="inlinePaper" title={v.item.title} onClick={()=>open(v.item,v.page,undefined,restore)}>
    <FileText/><span>{short(v.item,catalog)}</span>{v.page?'第 '+v.page+' 页':''}<ArrowUpRight/>
   </button>)}</>
}
