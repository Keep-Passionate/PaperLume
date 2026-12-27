import { getDocument, GlobalWorkerOptions, PDFWorker, VerbosityLevel, type PDFDocumentLoadingTask, type PDFDocumentProxy,
  type PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {drawFrame,nextFrame} from './frame'
import type { Rect } from '../types'
import { asPage, clamp, normalized } from './layout'
import { findMatches, normalizeQuery, pageText, type Match, type PageText } from './text'

GlobalWorkerOptions.workerSrc=workerUrl
export interface OutlineItem { title:string; page:number; depth:number }
export type Destination = string | unknown[]
type Bookmark = { title:string; dest:Destination|null; items:Bookmark[] }
export interface PageLink { rect:Rect; dest?:Destination; url?:string }

export function errorMessage(error:unknown) {
  switch ((error as Error)?.name) {
    case 'PasswordException': return '这份 PDF 已加密，请导入已解除密码保护的副本。'
    case 'InvalidPDFException': return 'PDF 文件损坏或格式无效，请检查原文件。'
    case 'ResponseException': return '无法读取本地 PDF，请检查文件是否存在。'
    default: return '此 PDF 无法打开，请检查文件格式或重新导入。'
  }
}

// Explicit workers are owned by the caller. Release them once all active and
// recently used documents and the short module warmup have retired.
let parser:PDFWorker|undefined, users=0, retirement:number|undefined
function acquireWorker() {
  window.clearTimeout(retirement)
  parser??=new PDFWorker({verbosity:VerbosityLevel.ERRORS})
  users++
  return parser
}
function releaseWorker() {
  if (--users===0) retirement=window.setTimeout(()=>{
    parser?.destroy()
    parser=undefined
  },45_000)
}

// Optional library-idle warmup. Only the local PDF.js worker module is loaded.
// No database, file URL, PDF bytes, or document metadata are accessed here.
export async function warmPdf():Promise<void> {
  const worker=acquireWorker()
  try {
    await worker.promise
  } finally {
    releaseWorker()
  }
}

export class PdfSession {
  readonly task:PDFDocumentLoadingTask
  readonly document:Promise<PDFDocumentProxy>
  private textCache=new Map<number,Promise<PageText>>()
  private readyPages=new Map<number,{page:PDFPageProxy;index:PageText;count:number}>()
  private frames=new Map<string,HTMLCanvasElement>()
  private pixels=0
  private pendingRaster?:{key:string;job:ReturnType<typeof drawFrame>;visible:()=>boolean}
  private searchToken=0
  stopped=false
  private reusable=false
  private outlineCache?:Promise<OutlineItem[]>


  constructor(url:string) {
    const file=new URL(url,document.baseURI)
    if (file.origin!==location.origin && !(location.origin==='https://paperlume.invalid' && /^https:\/\/(?:papers|proof)\.paperlume\.invalid\/[0-9a-f]{32}\.pdf$/.test(file.href))) throw new Error('Local files only')
    const assets = new URL('./pdfjs/',document.baseURI).href
    const worker=acquireWorker()
    try {
      this.task=getDocument({
        worker, url:file.href, cMapUrl:assets+'cmaps/', cMapPacked:true,
        standardFontDataUrl:assets+'standard_fonts/', wasmUrl:assets+'wasm/',
        iccUrl:assets+'iccs/', isEvalSupported:false, enableXfa:false,
        rangeChunkSize:256*1024, verbosity:VerbosityLevel.ERRORS
      })
    } catch (error) {
      releaseWorker()
      throw error
    }
    this.document=this.task.promise
    this.document.then(async doc=>{
      if(doc.numPages<=160 && (await doc.getDownloadInfo()).length<=24*1024*1024)this.reusable=true
    }).catch(()=>{})
  }

  async page(n:number) {
    const doc=await this.document
    return doc.getPage(asPage(n,doc.numPages))
  }

  ready(n:number){return this.stopped?undefined:this.readyPages.get(n)}

  private forgetText(n:number){this.textCache.delete(n);this.readyPages.delete(n)}

  text(n:number):Promise<PageText> {
    let lookup=this.textCache.get(n)
    if (lookup) this.textCache.delete(n)
    else lookup=this.page(n).then(async page=>{
      const index=pageText(await page.getTextContent(),page.getViewport({scale:1}))
      const doc=await this.document
      // Make the already decoded sheet available in the first layout pass.
      // Its lifetime and eviction policy follow the existing text cache.
      if(!this.stopped&&this.textCache.get(n)===lookup&&n===page.pageNumber)
         this.readyPages.set(n,{page,index,count:doc.numPages})
      return index
    })
    this.textCache.set(n,lookup)
    if (this.textCache.size>16) this.forgetText(this.textCache.keys().next().value!)
    return lookup
  }

  // The visible DOM owns its canvas. Evicted pages lend their canvas to a
  // small LRU, so scrolling back usually needs neither decoding nor repaint.
  takeFrame(key:string) {
    const frame=this.frames.get(key)
    if (frame) {
      this.frames.delete(key)
      this.pixels-=frame.width*frame.height
    }
    return frame
  }

  storeFrame(key:string,canvas:HTMLCanvasElement) {
    if (this.stopped) { canvas.width=0; return }
    const old=this.takeFrame(key)
    if (old) old.width=0
    this.pixels+=canvas.width*canvas.height
    this.frames.set(key,canvas)
    while (this.pixels>8_000_000 || this.frames.size>5) {
      this.takeFrame(this.frames.keys().next().value!)!.width=0
    }
  }

  // When a hover becomes an open, the same page can already be halfway
  // through painting. Transfer ownership instead of cancelling and restarting.
  stageFrame(page:PDFPageProxy,frame:NonNullable<ReturnType<typeof nextFrame>>){
    if(this.pendingRaster||this.stopped)return
    const state={visible:()=>false,key:frame.key}
    const job=drawFrame(page,frame,()=>state.visible())
    const pending=this.pendingRaster=Object.assign(state,{job})
    void job.done.then(()=>{
      if(this.pendingRaster!==pending)return
      this.pendingRaster=undefined
      this.storeFrame(frame.key,job.canvas)
    },()=>{
      if(this.pendingRaster===pending)this.pendingRaster=undefined
      job.canvas.width=0
    })
  }
  private cancelStaging(){
    const task=this.pendingRaster
    this.pendingRaster=undefined
    task?.job.cancel()
  }
  claimFrame(key:string,visible:()=>boolean){
    const pending=this.pendingRaster
    if(!pending)return
    if(pending.key!==key){
      if(visible())this.cancelStaging()
      return
    }
    this.pendingRaster=undefined
    pending.visible=visible
    return pending.job
  }

  private async resolve(dest:Destination) {
    const doc=await this.document
    const value=typeof dest==='string' ? await doc.getDestination(dest) : dest
    if (!value?.length) return
    const ref=value[0]
    let n:number
    if (typeof ref==='number') n=ref+1
    else if (ref && Number.isInteger(ref.num)) n=doc.cachedPageNumber(ref) ?? (await doc.getPageIndex(ref))+1
    else return
    if (n>=1 && n<=doc.numPages) return {n,value}
  }

  async destination(dest:Destination) {
    const target=await this.resolve(dest)
    if (!target) return
    const {n,value}=target, kind=value[1]?.name
    if (!['XYZ','FitH','FitBH','FitR'].includes(kind)) return {page:n}
    const view=(await this.page(n)).getViewport({scale:1})
    const x=kind==='XYZ'||kind==='FitR' ? value[2] : 0
    const y=kind==='XYZ' ? value[3] : kind==='FitR' ? value[5] : value[2]
    if (!Number.isFinite(y)) return {page:n}
    const [left,top]=view.convertToViewportPoint(x||0,y)
    return {page:n, rect:{x:clamp(left/view.width,0,1),y:clamp(top/view.height,0,1),w:0,h:0}}
  }

  outline():Promise<OutlineItem[]>{
    return this.outlineCache??=this.readOutline()
  }

  private async readOutline():Promise<OutlineItem[]> {
    const items=(await (await this.document).getOutline()) ?? []
    const list:{title:string;depth:number;dest:Destination}[]=[]
    const visit=(items:Bookmark[],depth:number)=>{
      for (const item of items) {
        if (item.dest!=null && item.title) list.push({title:item.title,depth,dest:item.dest})
        if (item.items?.length && depth<32) visit(item.items,depth+(item.dest!=null?1:0))
      }
    }
    visit(items,0)
    const result:OutlineItem[]=[]
    for (let i=0; i<list.length && !this.stopped; i+=12) {
      const group=list.slice(i,i+12)
      const pages=await Promise.all(group.map(item=>this.resolve(item.dest).catch(()=>undefined)))
      pages.forEach((dest,j)=>{ if (dest) result.push({title:group[j].title,depth:group[j].depth,page:dest.n}) })
    }
    return result
  }

  async search(query:string, update:(matches:Match[],done:boolean)=>void, missed:(count:number)=>void) {
    const token=++this.searchToken
    const needle=normalizeQuery(query)
    const matches:Match[]=[]
    update(matches,!needle)
    if (!needle) return
    const doc=await this.document
    let last=performance.now(), emitted=0, errors=0
    for (let n=1;n<=doc.numPages;n++) {
      if (this.stopped || token!==this.searchToken) return
      try {
        const index=await this.text(n)
        if (this.stopped || token!==this.searchToken) return
        for (const match of findMatches(n,index,needle)) matches.push(match)
      } catch { errors++ }
      if (this.stopped || token!==this.searchToken) return
      const elapsed=performance.now()-last
      if (n===doc.numPages || !emitted && matches.length || elapsed>=65) {
        update(matches,n===doc.numPages)
        emitted=matches.length
        last=performance.now()
        if (elapsed>=15) await new Promise(resolve=>setTimeout(resolve,0))
      }
    }
    if (errors && !this.stopped && token===this.searchToken) missed(errors)
  }

  park(page:number) {
    this.cancelStaging()
    this.searchToken++
    if (!this.reusable || this.stopped) return false
    // Retain the requested raster only. Its page number, scale and actual pixel
    // dimensions still have to match before it can be reused.
    // Neighbour pages can be evicted after the visible page. Their combined
    // footprint is irrelevant once we keep only the requested page.
    for (const key of [...this.frames.keys()]){
      if(!key.startsWith(page+'/'))this.takeFrame(key)!.width=0
    }
    while(this.pixels>4_000_000&&this.frames.size){
      this.takeFrame(this.frames.keys().next().value!)!.width=0
    }
    for(const n of this.textCache.keys())if(n!==page)this.forgetText(n)
    return true
  }

  releaseFrames() {
    for(const canvas of this.frames.values()) canvas.width=0
    this.frames.clear()
    this.pixels=0
  }

  dispose() {
    if (this.stopped) return
    this.stopped=true
    this.cancelStaging()
    this.textCache.clear()
    this.readyPages.clear()
    this.releaseFrames()
    // Let in-flight worker messages finish before terminating their document
    // transport. Destroying the message channel mid-reply can reject unrelated
    // requests on the same worker when repeatedly switching tabs.
    let released=false
    const destroy=()=>{
      if (released) return
      released=true
      window.clearTimeout(limit)
      this.task.destroy().catch(()=>{}).finally(releaseWorker)
    }
    const defer=()=>window.setTimeout(destroy,120)
    this.document.then(defer,defer)
    const limit=window.setTimeout(destroy,3000)
  }
}

// Only the last two small managed files can reside here. No new documents
// are opened, and no user selections, focus state or notes are cached.
const recentFiles=new Map<string,{file:PdfSession;timer:number}>()
function removeRecent(url:string){
  const entry=recentFiles.get(url)
  if(!entry)return
  window.clearTimeout(entry.timer)
  recentFiles.delete(url)
  return entry.file
}
type Opening={url:string;file:PdfSession;timer:number;planned?:boolean}
let opening:Opening|undefined
function clearOpening(){
  if(!opening)return
  const entry=opening
  opening=undefined
  window.clearTimeout(entry.timer)
  entry.file.dispose()
}

// Only speculative and closed files are retired here. Mounted PDFs keep
// their page, selection, search and visible canvases during a minimize.
if(typeof window!=='undefined')window.addEventListener('paperlume:trim',()=>{
 clearOpening()
 for(const url of recentFiles.keys()) removeRecent(url)?.dispose()
 if(users===0&&parser){
    window.clearTimeout(retirement)
    parser.destroy()
    parser=undefined
 }
})

// Once a reader enters a route, prepare at most one explicit next stop. Keep
// this separate from open history, reading position, selection and user notes.
// The caller retires the speculative read upon navigation or route dismissal.
export function stageStop(id:string,page:number,width:number) {
  if(!/^[a-f0-9]{32}$/.test(id)||!Number.isSafeInteger(page)||page<1)return
  const url='https://papers.paperlume.invalid/'+id+'.pdf'
  if(opening||recentFiles.has(url)||document.hidden)return
  let file:PdfSession
  try{file=new PdfSession(url)}catch{return}
  const entry:Opening={url,file,planned:true,timer:window.setTimeout(clearOpening,90000)}
  opening=entry
  const active=()=>entry===opening&&entry.planned&&!file.stopped&&!document.hidden
  const prepare=async()=>{
    const doc=await file.document
    if(!active())return
    if(doc.numPages>100||page>doc.numPages||(await doc.getDownloadInfo()).length>16*1024*1024){
      if(active())clearOpening()
      return
    }
    if(!active())return
    const p=await file.page(page)
    if(!active())return
    await file.text(page)
    if(!active()||!width)return
    const frame=nextFrame(p,width,window.devicePixelRatio||1)
    if(!frame)return
    file.stageFrame(p,frame)
  }
  void prepare().catch(()=>{if(active())clearOpening()})
  function retire(){if(entry===opening&&entry.planned)clearOpening()}
  return retire
}
export function beginPdf(url:string,page:number) {
  if(opening?.url===url){opening.planned=false;return}
  if(recentFiles.has(url))return
  clearOpening()
  try{
    const file=new PdfSession(url)
    opening={url,file,timer:window.setTimeout(clearOpening,4000)}
    void file.text(page).catch(()=>{})
  }catch{ /* the regular reader reports startup errors */ }
}
// A cold open must never wait inside a layout effect. Reclaim an existing
// session only if its requested page is already fully decoded.
export function resumeReady(url:string,page:number){
  const current=opening?.url===url?opening.file:recentFiles.get(url)?.file
  const sheet=current?.ready(page)
  if(!sheet)return
  return {file:resumePdf(url),...sheet}
}
export function resumePdf(url:string){
  if(opening?.url===url){
    const {file,timer}=opening
    window.clearTimeout(timer)
    opening=undefined
    return file
  }
  const item=removeRecent(url)
  return item&&!item.stopped?item:new PdfSession(url)
}
export function parkPdf(url:string,file:PdfSession,page:number){
  removeRecent(url)?.dispose()
  if(!/^https:\/\/(?:papers|proof)\.paperlume\.invalid\/[0-9a-f]{32}\.pdf$/.test(url)||!file.park(page)){
    file.dispose()
    return
  }
  while(recentFiles.size>=2)removeRecent(recentFiles.keys().next().value!)?.dispose()
  const timer=window.setTimeout(()=>removeRecent(url)?.dispose(),35000)
  recentFiles.set(url,{file,timer})
}
export function forgetPdf(id:string){
  const url='https://papers.paperlume.invalid/'+id+'.pdf'
  if(opening?.url===url)clearOpening()
  removeRecent(url)?.dispose()
}

export async function linksFor(page:PDFPageProxy):Promise<PageLink[]> {
  const links:PageLink[]=[]
  const view=page.getViewport({scale:1})
  for (const item of await page.getAnnotations({intent:'display'})) {
    if (item.subtype!=='Link' || !item.rect) continue
    const [x1,y1,x2,y2]=view.convertToViewportRectangle(item.rect)
    const rect=normalized(x1,y1,x2,y2,view)
    if (!(rect.w>0 && rect.h>0)) continue
    if (item.dest) links.push({rect,dest:item.dest})
    else if (typeof item.url==='string' && /^https?:\/\//i.test(item.url)) links.push({rect,url:item.url})
  }
  return links
}
