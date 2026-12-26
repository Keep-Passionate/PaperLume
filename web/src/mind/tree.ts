import type { Note, Paper } from '../types'
import type { OutlineItem } from '../pdf/PdfView'

export type NodeKind='paper'|'abstract'|'section'|'page'|'passage'|'note'|'notes'|'group'|'manual'
export type Branch={
  id:string; kind:NodeKind; title:string; original?:string; body?:string
  page?:number; end?:number; note?:Note; children:Branch[]
}
export type Personal={id:string; parent:string; title:string; page?:number}
export interface Changes { version:1; names:Record<string,string>; nodes:Personal[] }
export interface Preview { title:string; excerpts:string[]; lines?:string[]; missing?:boolean; failed?:boolean }
export const emptyChanges=():Changes=>({version:1,names:{},nodes:[]})
export const kinds:Record<NodeKind,string>={
  paper:'论文',abstract:'摘要',section:'章节',page:'页首文字',passage:'原文',note:'批注',notes:'批注',group:'分组',manual:'我的想法',
}

export function parseChanges(value:string):Changes {
  if (!value) return emptyChanges()
  const obj:Changes=JSON.parse(value)
  const names=obj?.names
  if (obj?.version!==1 || !names || Array.isArray(names) || typeof names!=='object' ||
      Object.values(names).some(n=>typeof n!=='string') || !Array.isArray(obj?.nodes) ||
      obj.nodes.some(n=>!n || typeof n.id!=='string' || !n.id.startsWith('m_') ||
        typeof n.parent!=='string' || typeof n.title!=='string' || n.page!=null && !Number.isInteger(n.page))) {
    throw Error('暂时无法读取已保存的导图。')
  }
  return obj
}

const tidy=(s:string)=>s.replace(/\s+/g,' ').trim()

// Use only extractive text. A short first line is often a real heading,
// but running heads, page numbers and publication metadata are poor branch titles.
export function preview(text:string,paperTitle:string):Preview {
  const lines=text.split(/\n+/).map(tidy).filter(s=>s &&
    !/^(?:\d{1,5}|(?:page|p\.)\s*\d+.*|https?:\/\/\S+|doi\s*:\s*\S+|arxiv\s*:\s*\S+)$/i.test(s))
  if (!text.trim()) return {title:'无可选文字',excerpts:[],missing:true}
  const candidates=lines.filter(s=>s.length>=4 && s.toLowerCase()!==tidy(paperTitle).toLowerCase())
  const heading=candidates.find(s=>s.length<110 && /^(?:\d{1,2}(?:\.\d+){0,3}[.)]?\s+|(?:abstract|introduction|background|methods?|results?|discussion|conclusions?|references|appendix|related work|limitations|acknowledgments?)\b|(?:摘要|引言|参考文献|结论|致谢|关键词|讨论|实验结果)|第[一二三四五六七八九十\d]+[节章])/i.test(s))
  const first=heading||candidates[0]||lines[0]||tidy(text)
  const title=first.match(/^.{3,100}?[。！？]|^.{15,120}?[.!?](?=\s|$)/u)?.[0]??first
  const paragraphs=candidates.filter(s=>s.length>=16 && s!==title && !/^[\s,\d.:;()\-]+$/.test(s))
  const prose=paragraphs.filter(s=>s.length>=46 || s.length>=22 && /[。！？]/u.test(s))
  const excerpts=(prose.length?prose:paragraphs).slice(0,4).map(s=>s.slice(0,1800))
  return {title:title.slice(0,260),excerpts,lines:candidates.slice(0,80).map(s=>s.slice(0,1800))}
}

function bucket(items:Branch[],prefix:string):Branch[] {
  if (items.length<=10) return items
  // Start long papers with a handful of balanced page ranges. Expand one
  // range at a time to keep very large documents responsive.
  const groupSize=Math.ceil(items.length/Math.min(8,Math.ceil(Math.sqrt(items.length))))
  const groups:Branch[]=[]
  for (let i=0;i<items.length;i+=groupSize) {
    const chunk=items.slice(i,i+groupSize)
    const first=chunk[0].page, last=chunk.at(-1)?.end??chunk.at(-1)?.page
    const id=prefix+'_'+i+'_'+groupSize
    const title=prefix.startsWith('pages') ? (chunk[0].kind==='page' && chunk[0].title!=='第 '+first+' 页'
      ? chunk[0].title:'第 '+first+' – '+last+' 页')
      : prefix.startsWith('marks') ? '批注 '+(i+1)+' – '+(i+chunk.length)
      : chunk[0].title+' …'
    groups.push({id,kind:'group',title,page:first,end:last,children:bucket(chunk,id)})
  }
  return groups
}

function chapters(outline:OutlineItem[],pages:number,previews:Map<number,Preview>) {
  const stack:Branch[]=[], list:Branch[]=[]
  for (const [index,item] of outline.entries()) {
    if (!item.title.trim() || item.page<1 || item.page>pages) continue
    const depth=Math.max(0,Math.min(stack.length,item.depth,20))
    const branch:Branch={id:'s_'+index,kind:'section',title:tidy(item.title),page:item.page,children:[]}
    stack.length=depth
    if (depth===0) list.push(branch)
    else stack[depth-1].children.push(branch)
    stack.push(branch)
  }
  const groupChildren=(parent:Branch)=>{
    parent.children.forEach(groupChildren)
    parent.children=bucket(parent.children,parent.id)
    if (!parent.children.length && parent.page) {
      const info=previews.get(parent.page)
      if (!info) return
      const start=info.lines?.findIndex(s=>s.toLowerCase()===parent.title.toLowerCase())??-1
      const after=info.lines?.slice(start+1)??[]
      const next=after.findIndex(s=>outline.some(c=>c.page===parent.page && c.title!==parent.title &&
        tidy(c.title).toLowerCase()===s.toLowerCase()))
      const near=start<0?info.excerpts:after.slice(0,next<0?undefined:next)
        .filter(s=>s.length>=46 || s.length>=22 && /[。！？]/u.test(s))
      parent.body=near[0]
      parent.children=near.slice(0,2).map((s,i)=>({
        id:'excerpt_'+parent.id+'_'+i,kind:'passage',title:s,body:s,page:parent.page,children:[]
      }))
    }
  }
  list.forEach(groupChildren)
  return bucket(list,'sections')
}

function pageBranches(pages:number,previews:Map<number,Preview>) {
  const list:Branch[]=[]
  for (let page=1;page<=pages;page++) {
    const info=previews.get(page)
    const branch:Branch={id:'p_'+page,kind:'page',page,title:info?.title||'第 '+page+' 页',
      body:info?.excerpts.join('\n\n'),children:[]}
    if (info && !info.failed) branch.children=info.excerpts.slice(0,3).map((s,i)=>({
      id:'q_'+page+'_'+i,kind:'passage',title:s,body:s,page,children:[]
    }))
    list.push(branch)
  }
  return bucket(list,'pages')
}

export function flatten(root:Branch) {
  const nodes=new Map<string,Branch>(),parents=new Map<string,string>()
  function visit(node:Branch) {
    nodes.set(node.id,node)
    for (const child of node.children) {
      parents.set(child.id,node.id)
      visit(child)
    }
  }
  visit(root)
  return {nodes,parents}
}

export function tree(paper:Paper, outline:OutlineItem[], pages:number, notes:Note[], previews:Map<number,Preview>, edits:Changes) {
  const root:Branch={id:'root',kind:'paper',title:paper.title||'未命名文献',children:[]}
  if (paper.abstract.trim()) root.children.push({id:'abstract',kind:'abstract',title:'论文摘要',body:paper.abstract,children:[]})
  const toc=chapters(outline,pages,previews)
  root.children.push(...(toc.length?toc:pageBranches(pages,previews)))
  if (notes.length) {
    const marks=notes.slice().sort((a,b)=>a.page-b.page).map<Branch>(note=>({
      id:'n_'+note.id,kind:'note',title:note.comment||note.text||'第 '+note.page+' 页批注',
      body:note.text,note,page:note.page,children:[],
    }))
    root.children.push({id:'notes',kind:'notes',title:'我的批注',children:bucket(marks,'marks')})
  }
  const {nodes}=flatten(root)
  for (const [id,title] of Object.entries(edits.names)) {
    const node=nodes.get(id)
    if (node && title.trim()) { node.original=node.title; node.title=title.trim() }
  }
  // Manual nodes are stored in insertion order. If a linked annotation was
  // deleted, keep the personal idea accessible under the paper.
  const levels=new Map<string,number>()
  for (const edit of edits.nodes) {
    if (nodes.has(edit.id)) continue
    const parent=(levels.get(edit.parent)??0)<12 ? nodes.get(edit.parent)??root : root
    const child:Branch={id:edit.id,kind:'manual',title:edit.title,page:edit.page,children:[]}
    parent.children.push(child)
    nodes.set(child.id,child)
    levels.set(child.id,(levels.get(parent.id)??0)+1)
  }
  return root
}
