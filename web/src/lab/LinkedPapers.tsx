import {useContext,useMemo} from 'react'
import {ArrowUpRight,FileText} from 'lucide-react'
import {Reading,citation,short} from '../catalog'
import type {Paper} from '../types'
import {useDesk} from './types'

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
export function Paired({items,preview=false}:{items:Paper[];preview?:boolean}){
 const {catalog}=useContext(Reading)
 const {open}=useDesk()
 return <div className="pairedRefs" aria-label="对照论文">
  {items.map((t,i)=><button key={t.id+i} disabled={preview} type="button" title={t.title} onClick={()=>open(t)}>
   <span>{i+1}</span><b>{short(t,catalog)}</b>
   <small>{citation(t)}</small>{!preview&&<ArrowUpRight/>}
  </button>)}
 </div>
}

// Inline links are only active for papers already available in this project.
// The text around the links is rendered as plain text, including untrusted markup.
export function LinkedText({value,papers}:{value:string;papers:Paper[]}){
 const {catalog}=useContext(Reading)
 const {overview,open}=useDesk()
 const parts=useMemo(()=>{
   const tokens=Array.from(value.matchAll(/paperlume:\/\/paper\/([a-f0-9]{32})(?:\?page=([1-9]\d{0,5}))?(?![a-zA-Z0-9_?/#&-])/g))
   if(!tokens.length)return [value]
   const ids=new Set(overview?.papers)
   const local=new Map(papers.filter(t=>ids.has(t.id)&&!t.deletedAt).map(t=>[t.id,t]))
   const content:(string|{item:Paper;page?:number})[]=[]
   let offset=0
   for(const token of tokens.slice(0,50)){
     const item=local.get(token[1])
     const page=Number(token[2])||undefined
     if(!item||page&&(!item.hasPdf||page>item.pages))continue
     content.push(value.slice(offset,token.index),{item,page})
     offset=token.index!+token[0].length
   }
   content.push(value.slice(offset))
   return content
 },[overview,papers,value])
 return <>{parts.map((v,i)=>typeof v==='string'?v:
   <button key={i} type="button" className="inlinePaper" title={v.item.title} onClick={()=>open(v.item,v.page)}>
    <FileText/><span>{short(v.item,catalog)}</span>{v.page?'第 '+v.page+' 页':''}<ArrowUpRight/>
   </button>)}</>
}
