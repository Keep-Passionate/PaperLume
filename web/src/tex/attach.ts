import {parseBib} from '../exchange/bib'
import type {LocalRef} from '../writing/document'
import {citationKeys} from './syntax'

const plain=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
function same(a:LocalRef,b:LocalRef){
 if(a.doi&&b.doi)return a.doi.toLowerCase()===b.doi.toLowerCase()
 if(a.arxiv&&b.arxiv)return a.arxiv===b.arxiv
 return plain(a.title)===plain(b.title)
}
// Read metadata only. Never resolve an attachment or an external resource from a .bib.
export function candidates(text:string,slots:Map<string,LocalRef>,sections:{text:string}[]){
 const keys:string[]=[]
 const entries=parseBib(text,keys)
 if(entries.length>3000)throw Error('这个 BibTeX 文件超过 3000 条，请分批导出相关题录。')
 const cited=new Set(sections.flatMap(s=>citationKeys(s.text)))
 const unavailable:string[]=[],conflict=new Set<string>(),used=new Map<string,LocalRef>(),repeat=new Set<string>()
 for(let i=0;i<keys.length;i++){
   const key=keys[i],p=entries[i]
   if(!p.title||!key||!/^[a-zA-Z0-9_.:+-]{1,92}$/.test(key)||p.title.length>3000||p.authors.length>8000){
     unavailable.push(key.slice(0,92)||'无键名');continue
   }
   const value:LocalRef={key,paperId:'',title:p.title,authors:p.authors,venue:p.venue.slice(0,600),year:p.year,
    doi:p.doi,arxiv:p.arxiv,url:p.doi?'https://doi.org/'+p.doi:p.arxiv?'https://arxiv.org/abs/'+p.arxiv:''}
   const prior=slots.get(key)||used.get(key)
   if(prior){
     if(!same(value,prior))conflict.add(key)
     else repeat.add(key)
     continue
   }
   used.set(key,value)
 }
 const all=[...used.values()].filter(r=>!conflict.has(r.key))
 return {all,matched:all.filter(r=>cited.has(r.key)),unavailable,conflict:[...conflict],repeat:repeat.size}
}
