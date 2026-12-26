import type { PageViewport } from 'pdfjs-dist'
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api'
import type { Rect } from '../types'
import { clamp, normalized } from './layout'

export interface Paragraph { text:string; rects:Rect[] }
interface Run {
  id:number; text:string; x:number; right:number; top:number; bottom:number
  em:number; rtl:boolean; rotated:boolean
}
interface Line extends Omit<Run, 'id'|'rtl'> { runs:Run[] }
export interface Block extends Paragraph { lines:Line[] }
export interface PageText {
  raw:TextContent; text:string; blocks:Block[]; byRun:Map<number,Block>
}
export interface SpanMatch { id:number; from:number; to:number }
export interface Match { page:number; rect:Rect; spans:SpanMatch[] }

// Keep the first hyphen in compounds such as "state-of-the-art". Remove the
// common single syllable split in Latin prose, and avoid extra CJK whitespace.
export function joinLines(a:string,b:string) {
  a = a.trimEnd()
  b = b.trimStart()
  if (!a || !b) return a+b
  if (/[\u00ad]$/.test(a) || (/(?:^|\s)[a-zA-Z]{2,}-$/.test(a) && /^[a-z]/.test(b))) return a.slice(0,-1)+b
  if (/[-\u2011]$/.test(a) || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。！？、：；]$/u.test(a) &&
    /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。！？、：；]/u.test(b)) return a+b
  return a+' '+b
}

function geom(item:TextItem, id:number, viewport:PageViewport, ascent:number):Run {
  const [a,b,c,d,tx,ty] = item.transform
  const [x,y] = viewport.convertToViewportPoint(tx,ty)
  const em = Math.max(1, Math.hypot(c,d)*viewport.userUnit)
  const theta = (Math.atan2(b,a) - viewport.rotation*Math.PI/180)
  const dx = Math.cos(theta), dy = -Math.sin(theta)
  const width = item.width*viewport.userUnit
  const x1 = x + em*ascent*dy, y1 = y - em*ascent*dx
  const l = x1+Math.min(0,dx*width)+Math.min(0,-dy*em)
  const t = y1+Math.min(0,dy*width)+Math.min(0,dx*em)
  return {
    id, x:l, top:t, right:l+Math.abs(dx*width)+Math.abs(dy*em),
    bottom:t+Math.abs(dy*width)+Math.abs(dx*em), em, text:item.str,
    rtl:item.dir === 'rtl', rotated:Math.abs(dy)>.5,
  }
}

const midY = (r:Run|Line) => (r.top+r.bottom)/2
function makeLines(runs:Run[]) {
  const lines:Line[] = []
  for (const run of runs.sort((a,b) => midY(a)-midY(b) || a.x-b.x)) {
    // Inspect a small number of neighbours, never all glyph pairs. Distinct
    // columns can have identical baselines in a two-column article.
    let line:Line | undefined
    for (let j=lines.length-1; j>=Math.max(0,lines.length-16); j--) {
      const l=lines[j], em=Math.max(l.em,run.em)
      if (l.rotated || run.rotated || Math.abs(midY(l)-midY(run)) > .48*em) continue
      if (Math.max(run.x-l.right, l.x-run.right) <= em*1.3) { line=l; break }
    }
    if (!line) {
      lines.push({ ...run, runs:[run] })
      continue
    }
    line.x = Math.min(line.x,run.x)
    line.right = Math.max(line.right,run.right)
    line.top = Math.min(line.top,run.top)
    line.bottom = Math.max(line.bottom,run.bottom)
    line.em = Math.max(line.em,run.em)
    line.runs.push(run)
  }
  for (const line of lines) {
    const rtl = line.runs[0].rtl
    line.runs.sort((a,b)=>rtl ? b.x-a.x : a.x-b.x)
    let text=''
    for (const [i,r] of line.runs.entries()) {
      const prev = line.runs[i-1]
      const gap = prev && (rtl ? prev.x-r.right : r.x-prev.right)
      if (gap > .13*line.em && !/\s$/.test(text) && !/^\s/.test(r.text)) text+=' '
      text+=r.text
    }
    line.text=text.trim()
  }
  return lines.sort((a,b) => a.top-b.top || a.x-b.x)
}

function continues(a:Line,b:Line) {
  if (a.rotated || b.rotated) return false
  const heading=/^(?:abstract|introduction|related work|methods?|experiments?|results?|conclusions?|references|摘要|结论|引言|参考文献)[.：:]?$/i
  if (heading.test(a.text) || heading.test(b.text)) return false
  const rise = (midY(b)-midY(a)) / a.em
  if (rise<.65 || rise>1.8 || Math.abs(b.em-a.em)>.18*a.em) return false
  if (Math.abs(b.x-a.x)>2.4*a.em || Math.min(a.right,b.right)<=Math.max(a.x,b.x)) return false
  if (/^(?:[•▪◦]|(?:\d+[.)]|\([a-z0-9]+\))\s)/.test(b.text)) return false
  if (/[.!?。！？][)"”’\]]*$/.test(a.text) &&
      (b.x-a.x>.7*a.em || b.right-a.right>4*a.em && a.right-a.x<20*a.em)) return false
  return true
}

function orderBlocks(blocks:Block[], width:number) {
  // Wide headings and figures break the page into bands. Within a band,
  // finish the left column before moving to the right one.
  const ordered:Block[] = [], left:Block[]=[], right:Block[]=[]
  const flush=()=>{ ordered.push(...left,...right); left.length=right.length=0 }
  for (const block of blocks) {
    const x=Math.min(...block.lines.map(l=>l.x)), end=Math.max(...block.lines.map(l=>l.right))
    if (x>width*.48) right.push(block)
    else if (end<width*.56) left.push(block)
    else { flush(); ordered.push(block) }
  }
  flush()
  return ordered
}

export function pageText(raw:TextContent, viewport:PageViewport):PageText {
  const runs:Run[] = []
  let id=0
  for (const item of raw.items) {
    if (!('str' in item)) continue
    if (item.str.trim()) runs.push(geom(item,id,viewport,clamp(raw.styles[item.fontName]?.ascent || .8,.5,1.2)))
    id++
  }
  const blocks:Block[] = [], byRun = new Map<number,Block>()
  for (const line of makeLines(runs)) {
    let block:Block|undefined
    for (let j=blocks.length-1;j>=Math.max(0,blocks.length-10);j--) {
      if (continues(blocks[j].lines.at(-1)!,line)) { block=blocks[j]; break }
    }
    if (!block) {
      block={ text:'',rects:[],lines:[] }
      blocks.push(block)
    }
    block.text=joinLines(block.text,line.text)
    block.lines.push(line)
    block.rects.push(normalized(line.x,line.top,line.right,line.bottom,viewport))
    for (const run of line.runs) byRun.set(run.id,block)
  }
  const ordered=orderBlocks(blocks,viewport.width)
  return {raw, text:ordered.map(b=>b.text).join('\n\n'), blocks:ordered, byRun}
}

export function normalizeQuery(text:string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\u00ad]+/g,'')
}

// Build a reversible mapping only when the user searches. Retain ranges of
// matching glyphs, not a second full-document copy of glyph positions.
export function findMatches(page:number,index:PageText,query:string,sourceOrder=false) {
  const matches:Match[]=[]
  if (!query) return matches
  for (const block of sourceOrder?sourceRows(index):index.blocks) {
    const ids:number[]=[], offsets:number[]=[], lengths:number[]=[], rows:number[]=[]
    let haystack=''
    for (const [row,line] of block.lines.entries()) {
      for (const run of line.runs) {
        let i=0
        const plain=/^[\x20-\x7e]*$/.test(run.text)
        for (const ch of run.text) {
          const part=plain ? ch===' ' ? '' : ch.toLowerCase() : normalizeQuery(ch)
          haystack+=part
          for (let n=0;n<part.length;n++) {
            ids.push(run.id); offsets.push(i); lengths.push(ch.length); rows.push(row)
          }
          i+=ch.length
        }
      }
      if (!sourceOrder && row+1<block.lines.length && haystack.endsWith('-') &&
          !joinLines(line.text,block.lines[row+1].text).startsWith(line.text)) {
        haystack=haystack.slice(0,-1)
        ids.pop(); offsets.pop(); lengths.pop(); rows.pop()
      }
    }
    for (let i=haystack.indexOf(query); i!==-1; i=haystack.indexOf(query,i+query.length)) {
      const spans:SpanMatch[]=[]
      for (let j=i;j<i+query.length;j++) {
        const prev=spans.at(-1)
        if (prev && prev.id===ids[j]) prev.to=offsets[j]+lengths[j]
        else spans.push({ id:ids[j], from:offsets[j], to:offsets[j]+lengths[j] })
      }
      matches.push({ page,rect:block.rects[rows[i]],spans })
    }
  }
  return matches
}

// Small caps, split captions and mathematical runs can create a paragraph
// boundary in the middle of a literal quote. Try the original PDF run order
// on this one page only, retaining each run's own on-screen line rectangle.
function sourceRows(index:PageText) {
  const rows=index.blocks.flatMap(block=>block.lines.flatMap((line,i)=>
    line.runs.map(run=>({run,rect:block.rects[i]})))).sort((a,b)=>a.run.id-b.run.id)
  return [{lines:rows.map(row=>({text:row.run.text,runs:[row.run]})),rects:rows.map(row=>row.rect)}]
}

export function findPassage(page:number,index:PageText,phrase:string) {
  const query=normalizeQuery(phrase)
  const matches=findMatches(page,index,query)
  if(matches.length||query.length<12||query.length>6000)return matches
  return findMatches(page,index,query,true)
}
