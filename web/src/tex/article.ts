import {visibleSource,editorBody,citationKeys,numberedText,unescapeTex} from './syntax'
export {editorBody} from './syntax'
import type {Draft,LocalRef,Section} from '../writing/document'
import {newDraft,newSection,urlOf} from '../writing/document'
import type {Paper} from '../types'
import type {Catalog} from '../catalog'

const special:Record<string,string>={'\\':'\\textbackslash{}','^':'\\textasciicircum{}','~':'\\textasciitilde{}'}
export const escapeTex=(value:string)=>value.replace(/\s+/g,' ').trim().replace(/[\\{}#$%&_^~]/g,ch=>special[ch]||'\\'+ch)
const slug=(s:string)=>s.replace(/[^A-Za-z0-9:._+-]/g,'').slice(0,92)
export const citeKey=(p:Paper,c:Catalog)=>{
  const code=slug(c[p.id]?.code||'')
  if(code&&/^[a-zA-Z]/.test(code))return code
  const name=(p.authors.split(';')[0]||'').trim().split(/,|\s+/)
  const family=slug(name.at(-1)||'').slice(0,20)
  return (family&&/^[a-zA-Z]/.test(family)?family:'ref')+slug(p.year)+p.id.slice(0,5)
}
export const referenceFor=(p:Paper,c:Catalog):LocalRef=>({
  key:citeKey(p,c),paperId:p.id,title:p.title,authors:p.authors,venue:p.venue,year:p.year,doi:p.doi,
  arxiv:p.arxiv,url:c[p.id]?.url||(p.doi?'https://doi.org/'+p.doi:p.arxiv?'https://arxiv.org/abs/'+p.arxiv:'')
})
const idOf=(r:LocalRef)=>(r.doi?'doi-'+r.doi:r.arxiv?'arxiv-'+r.arxiv:r.paperId?'doc-'+r.paperId:'title-'+r.title).toLowerCase()
const people=(r:LocalRef)=>r.authors.split(/\s*;\s*/).filter(Boolean)
export const citeInText=(r:LocalRef)=>{
 const names=people(r)
 const authors=names.length>5?names.slice(0,3).join(', ')+', et al.':names.join(', ')
 return [authors,r.title,r.venue,r.venue.includes(r.year)?'':r.year,r.doi?'doi:'+r.doi:r.arxiv?'arXiv:'+r.arxiv:r.url].filter(Boolean).join('. ')
}
export function bibString(refs:LocalRef[]){
  return refs.map(r=>{
    const meeting=/\b(ACL|EMNLP|NAACL|ICLR|ICML|NeurIPS|NIPS|SIGIR|KDD|AAAI|IJCAI|CIKM|DAC|CVPR|ICCV|ECCV|INFOCOM|WWW|ICDE|SIGMOD|COLING|EACL|CoNLL|ICASSP|ICSE|USENIX|OSDI|NSDI|EDBT|WSDM)\b/i.test(r.venue)
    const kind=!r.venue||/arxiv/i.test(r.venue)?'misc':meeting?'inproceedings':'article'
    const fields=[['title','{'+escapeTex(r.title)+'}'],
      ['author',people(r).map(n=>escapeTex(n)).join(' and ')],
      [meeting?'booktitle':'journal',kind==='misc'?'':escapeTex(r.venue)],
      ['year',escapeTex(r.year)],['doi',escapeTex(r.doi)],['eprint',escapeTex(r.arxiv)],
      ['archivePrefix',r.arxiv?'arXiv':''],['url',/^https:\/\/[^\s{}\\]+$/.test(r.url)?r.url:'']]
    return '@'+kind+'{'+r.key+',\n'+fields.filter(([,v])=>!!v).map(([k,v])=>'  '+k+' = {'+v+'}').join(',\n')+'\n}'
  }).join('\n\n')+(refs.length?'\n':'')
}

const pagesOf=new WeakMap<Section,string[]>()
const keysOfSection=(s:Section)=>{
 let keys=pagesOf.get(s)
 if(!keys){keys=citationKeys(s.text);pagesOf.set(s,keys)}
 return keys
}
function indexLibrary(papers:Paper[],catalog:Catalog){
 const slots=new Map<string,LocalRef>(),docs=new Map<string,LocalRef>()
 for(const p of papers){
   const r=referenceFor(p,catalog)
   const first=r.key
   for(let n=0;slots.has(r.key);n++)r.key=first.slice(0,77)+'_'+p.id.slice(0,7)+(n||'')
   slots.set(r.key,r);docs.set(p.id,r)
 }
 return {slots,docs,catalog}
}
const indexed=new WeakMap<Paper[],ReturnType<typeof indexLibrary>>()
export function references(d:Draft,papers:Paper[],catalog:Catalog){
 let library=indexed.get(papers)
 if(!library||library.catalog!==catalog){library=indexLibrary(papers,catalog);indexed.set(papers,library)}
 const slots=new Map<string,LocalRef>(),order:LocalRef[]=[],byID=new Map<string,number>()
 const numbers:Record<string,number>=Object.create(null),aliases=new Map<string,string>(),missing=new Set<string>()
 function insert(ref:LocalRef,fixed=false){
   const id=idOf(ref),prior=byID.get(id)
   let index=prior||0
   if(prior&&!fixed)aliases.set(ref.key,order[prior-1].key)
   else{index=order.push(ref);byID.set(id,index)}
   numbers[ref.key]=index
 }
 for(const r of d.localRefs||[]){
    if(r.key&&slug(r.key)===r.key)slots.set(r.key,r)
 }
 // A pasted [n] points at the original list forever. New TeX references follow it.
 for(const a of d.citations){
   const p=library.docs.get(a.localId)
   const r=p?{...p}:{key:slug(a.key)||'ref'+(order.length+1),paperId:a.localId||'',title:a.title,authors:a.authors,
    year:a.venue.match(/\b(?:19|20)\d\d\b/)?.[0]||'',venue:a.venue,doi:'',arxiv:'',url:urlOf(a)}
   const first=r.key
   for(let n=1;;n++){
     const existing=slots.get(r.key)||library.slots.get(r.key)
     if(!numbers[r.key]&&(!existing||idOf(existing)===idOf(r)))break
     r.key=first.slice(0,79)+'_c'+n
   }
   slots.set(r.key,r);insert(r,true)
 }
 for(const key of d.bibOrder||[]){
   const item=slots.get(key)
   if(item&&!numbers[key])insert(item,true)
 }
 for(const s of d.sections){
   for(const key of keysOfSection(s)){
      if(numbers[key]||missing.has(key))continue
      const ref=slots.get(key)||library.slots.get(key)
      if(ref)insert(ref)
      else missing.add(key)
   }
 }
 const books=library.slots
 return {order,get slots(){return slots.size?new Map([...books,...slots]):books},numbers,missing:[...missing],aliases}
}
const sources=new Set(['aclanthology.org','proceedings.neurips.cc','proceedings.mlr.press','openaccess.thecvf.com','doi.org',
 'arxiv.org','openreview.net','dl.acm.org','ieeexplore.ieee.org','neurips.cc','ojs.aaai.org','www.usenix.org','acm.org'])
export function exportURL(r:LocalRef){
 for(const url of [r.url,r.doi?'https://doi.org/'+r.doi:'',r.arxiv?'https://arxiv.org/abs/'+r.arxiv:'']){
   const parts=/^https:\/\/([a-z0-9.-]+)\/[A-Za-z0-9./_():?=+&~-]+$/.exec(url)
   if(parts&&sources.has(parts[1]))return url
 }
 return ''
}
export function manuscript(d:Draft,ref:ReturnType<typeof references>){
 return {title:d.title.trim()||'未命名稿件',byline:d.byline?.trim()||'',
   sections:d.sections.map(s=>({name:s.name,text:numberedText(s.text,ref.numbers)})).filter(s=>s.text.trim()),
   references:ref.order.map(r=>({title:r.title,authors:r.authors,url:exportURL(r),venue:[r.venue,r.venue.includes(r.year)?'':r.year].filter(Boolean).join(' ')}))}
}
export function manuscriptMarkdown(m:ReturnType<typeof manuscript>){
 const lines=['# '+m.title,...(m.byline?[m.byline]:[]),...m.sections.map(s=>'## '+s.name+'\n\n'+s.text.trim())]
 if(m.references.length)lines.push('## 参考文献',...m.references.map((r,i)=>
   '['+(i+1)+'] '+[r.authors,r.title,r.venue].filter(Boolean).map(v=>v.replace(/\.*$/,'.')).join(' ')+(r.url?' <'+r.url+'>':'')))
 return lines.join('\n\n')+'\n'
}

export type Origin={start:number;end:number;id:string;name:string}
export type ArticleText={layout:'single'|'double';body:string;bib:string;origins:Origin[];missing:string[];order:LocalRef[]}
export function originOf(origins:Origin[],line:number){
 const position=origins.find(x=>line>=x.start&&line<=x.end)
 return position?{id:position.id,name:position.name,row:line-position.start+1}:null
}
export function typeset(d:Draft,papers:Paper[],catalog:Catalog):ArticleText{
 const {order,missing,aliases}=references(d,papers,catalog)
 const rows=['\\title{'+escapeTex(d.title||'未命名稿件')+'}','\\author{'+escapeTex(d.byline||'')+'}','\\maketitle','']
 const origins:Origin[]=[]
 for(const s of d.sections){
   if(!s.text.trim())continue
   const abstract=s.kind==='abstract'
   if(abstract)rows.push('\\begin{abstract}')
   else if(s.name&&s.name!=='正文'&&!/^\s*\\(?:section|chapter)\*?\s*\{/.test(s.text))rows.push('\\section{'+escapeTex(s.name)+'}')
   const start=rows.length+1
   for(const line of editorBody(s.text,aliases).split('\n'))rows.push(line)
   origins.push({id:s.id,start,end:rows.length,name:s.name})
   if(abstract)rows.push('\\end{abstract}')
   rows.push('')
 }
 if(order.length){
  rows.push('\\begin{thebibliography}{'+Math.max(9,order.length)+'}')
  for(const r of order)rows.push('\\bibitem{'+r.key+'} '+(r.bibItem||escapeTex(citeInText(r))))
  rows.push('\\end{thebibliography}')
 }
 return {layout:d.texLayout==='double'?'double':'single',body:rows.join('\n'),bib:bibString(order),origins,missing,order}
}

export function importTex(raw:string,name:string){
 const d=newDraft()
 const header=visibleSource(raw.slice(0,4096)).split(/\\begin\{document\}/,1)[0]
 const opts=header.match(/\\documentclass\s*\[([^\]]*)\]\s*\{article\}/)?.[1]||''
 if(opts.split(',').some(k=>k.trim()==='twocolumn'))d.texLayout='double'
 const printable=(s:string)=>unescapeTex(s).replace(/\\(?:textbf|textit|emph|url|textnormal|textrm)\{([^{}]*)\}/g,'$1').replace(/\s+/g,' ').trim()
 d.title=unescapeTex(raw.match(/\\title\{((?:\\.|[^{}\\])*)\}/)?.[1]||'')||name||'导入的 LaTeX 稿件'
 d.byline=unescapeTex(raw.match(/\\author\{((?:\\.|[^{}\\])*)\}/)?.[1]||'')
 const text=(raw.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/)?.[1]??raw)
    .replace(/^\s*\\(?:title|author|date)\{(?:\\.|[^{}\\])*\}[ \t]*$/gm,'')
    .replace(/^\s*\\(?:bibliography|bibliographystyle|addbibresource)\{[^{}\n]*\}[ \t]*$/gm,'')
    .replace(/\\maketitle\b/,'').trim()
    .replace(/\\begin\{thebibliography\}\{[^{}]*\}([\s\S]*?)\\end\{thebibliography\}/g,(original,body:string)=>{
      const items=Array.from(body.matchAll(/\\bibitem\{([A-Za-z0-9:._+-]{1,92})\}/g))
      if(!items.length||d.bibOrder||body.slice(0,items[0].index).trim())return original
      const refs=items.map((m,i):LocalRef=>{
        const bibItem=body.slice(m.index!+m[0].length,items[i+1]?.index??body.length).trim()
        return {key:m[1],bibItem,title:printable(bibItem),authors:'',paperId:'',venue:'',year:'',doi:'',arxiv:'',url:''}
      })
      if(refs.some(r=>!r.title)||new Set(refs.map(r=>r.key)).size!==refs.length)return original
      d.localRefs=refs;d.bibOrder=refs.map(r=>r.key)
      return ''
    }).trim()
 const headings=Array.from(text.matchAll(/^\\section\*?\{([^{}]+)\}\s*/gm))
 const first=text.slice(0,headings[0]?.index??text.length).trim()
 const parts:Section[]=first?[{...newSection('正文'),text:first}]:[]
 for(let i=0;i<headings.length;i++){
   const h=headings[i]
   parts.push({...newSection(unescapeTex(h[1])),text:text.slice(h.index!+h[0].length,headings[i+1]?.index??text.length).trim()})
 }
 if(!parts.length||parts.length>140||parts.some(s=>s.text.length>320000))throw Error('请检查正文内容，每节不超过 32 万字符，最多 140 节。')
 d.sections=parts;d.active=parts[0].id
 return d
}
