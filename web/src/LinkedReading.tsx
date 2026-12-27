import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject,type ReactNode} from 'react'
import {ArrowDown,ArrowUp,BookMarked,Check,Columns2,Copy,FileText,LocateFixed,MessagesSquare} from 'lucide-react'
import {copy,useStable} from './bridge'
import {Button} from './ui'
import {useDesk} from './lab/types'
import {paragraphAt} from './paragraphPairs'
import {pipeTable,readingRows,type ReadingRow} from './linkedRows'
import type {Paragraph,PdfHandle} from './pdf/PdfView'
import type {Rect} from './types'
import './linked-reading.css'

type Pdf=RefObject<PdfHandle|null>
export type LinkedMode='paper'|'text'
export type LinkedOptions={
 pdf:Pdf
 mode:LinkedMode
 change:(mode:LinkedMode)=>void
 resize:(wide:boolean)=>void
 locate:(page:number,rects:Rect[])=>void
}
type Props={
 link:LinkedOptions;tools?:ReactNode
 paper:string;page:number;source:string;output:string;full:boolean;finished:boolean
 selection?:string;name:string;target:string;active:boolean;supplied:Rect[]
}
function rects(row:ReadingRow,paragraphs:Paragraph[]){
 const items=row.indexes.map(i=>paragraphs[i])
 if(items.some(t=>!t)||items.map(t=>t.text).join('\n\n').trim()!==row.source.trim())return []
 return items.flatMap(t=>t.rects)
}
function fragment(boxes:Rect[]){
 if(!boxes.length)return
 const x=Math.max(0,Math.min(...boxes.map(r=>r.x))-.012),y=Math.max(0,Math.min(...boxes.map(r=>r.y))-.011)
 const w=Math.min(1,Math.max(...boxes.map(r=>r.x+r.w))+.012)-x
 const h=Math.min(1,Math.max(...boxes.map(r=>r.y+r.h))+.011)-y
 if(w>.08&&h>.01&&h<.8)return {x,y,w,h}
}
const OriginalTable=memo(function OriginalTable({pdf,page,row,boxes}:{pdf:Pdf;page:number;row:ReadingRow;boxes:Rect[]}){
 const el=useRef<HTMLCanvasElement>(null)
 const [ready,set]=useState(false)
 const [failed,fallback]=useState(false)
 const region=useMemo(()=>fragment(boxes),[boxes])
 useEffect(()=>{
   const canvas=el.current
   if(!canvas||!region||!pdf.current)return
   const cancel=new AbortController()
   // Only rasterize nearby tables, not every figure on an unopened page.
   const observer=new IntersectionObserver(entries=>{
     if(entries.every(e=>!e.isIntersecting))return
     observer.disconnect()
     void pdf.current?.drawFragment(page,region,canvas,cancel.signal).then(ok=>{
       if(!cancel.signal.aborted){set(ok);fallback(!ok)}
     }).catch(()=>{if(!cancel.signal.aborted)fallback(true)})
   },{rootMargin:'360px'})
   observer.observe(canvas.parentElement!)
   return ()=>{observer.disconnect();cancel.abort();canvas.width=0;canvas.height=0}
 },[region,pdf,page])
 return <div className="linkedFacsimile">
   {region&&!ready&&!failed&&<div className="linkedPlaceholder" style={{aspectRatio:String(Math.max(.8,Math.min(4,region.w/region.h*.72)))}}>正在读取原版表格…</div>}
   <canvas hidden={!ready} ref={el} role="img" aria-label={row.label+' 原版截图'}/>
   {ready?<details><summary>提取的原文与数值</summary><p dir="auto">{row.source}</p></details>:
       (!region||failed)&&<p dir="auto">{row.source}</p>}
 </div>
})
const TranslationText=memo(function TranslationText({value}:{value:string}){
 const parts=value.split(/\n[ \t]*\n+/)
 return parts.map((part,i)=>{
    const table=pipeTable(part)
    if(!table)return <p key={i} dir="auto">{part}</p>
    return <div key={i} className="linkedTable" tabIndex={0} aria-label="译文表格，可横向滚动">
      <table><thead><tr>{table[0].map((v,j)=><th scope="col" key={j}>{v}</th>)}</tr></thead>
       <tbody>{table.slice(1).map((r,k)=><tr key={k}>{r.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
 })
})
function nearest(lines:Rect[][],x:number,y:number){
 let best=-1,score=Number.POSITIVE_INFINITY
 for(let i=0;i<lines.length;i++)for(const r of lines[i]){
   const dx=Math.max(r.x-x,x-r.x-r.w,0),dy=Math.max(r.y-y,y-r.y-r.h,0)
   const d=dx*dx+dy*dy*3
   if(d<score){best=i;score=d}
 }
 return best
}
const pad=(n:number)=>String(n).padStart(2,'0')
export function LinkedReading({link,tools,paper,page,source,output,full,finished,selection,name,target,active,supplied}:Props){
 const {show,active:project}=useDesk()
 const {pdf,mode,change,locate}=link
 const wide=mode==='text'
 const [position,setPosition]=useState(0)
 const [paragraphs,load]=useState<Paragraph[]>([])
 const [synced,sync]=useState(true)
 const view=useRef<HTMLDivElement>(null),hold=useRef(0),previous=useRef(wide)
 // Streaming deltas update a single text node. Group only after the final response.
 const stable=finished?output:''
 const rows=useMemo(()=>readingRows(source,stable,full),[source,stable,full])
 const current=Math.min(position,rows.length-1)
 const areas=useMemo(()=>rows.map(r=>full?rects(r,paragraphs):supplied),[rows,paragraphs,supplied,full])
 const canFollow=rows.length>1&&areas.some(r=>r.length>0)
 useEffect(()=>{
   if(!full||!active)return
   let live=true
   void pdf.current?.getPageParagraphs(page).then(v=>{if(live)load(v)}).catch(()=>{})
   return ()=>{live=false}
 },[pdf,page,full,active])
 const move=useStable((i:number,scroll=true,pin=false)=>{
   if(i<0||i>=rows.length)return
   setPosition(i)
   const row=view.current?.querySelector<HTMLElement>('[data-linked="'+i+'"]')
   if(scroll&&row){
     const host=row.closest<HTMLElement>('.trans')!
     const top=row.getBoundingClientRect().top-host.getBoundingClientRect().top
     const margin=(host.querySelector(':scope > .readingDock')?.clientHeight||0)+52
     if(pin||top<margin-2||top>host.clientHeight-Math.min(row.clientHeight,130))
       host.scrollTop+=top-margin
   }
 })
 const seek=useStable((i:number)=>{
    hold.current=performance.now()+300
    move(i)
    if(wide)change('paper')
    locate(page,areas[i])
 })
 useLayoutEffect(()=>{
    if(previous.current!==wide){
       previous.current=wide
       if(active)move(current,true,true)
    }
 },[wide,active,move,current])
 useEffect(()=>{
    if(!active||!selection)return
    const n=paragraphAt(rows,selection)
    if(n>=0)move(n)
 },[active,selection,rows,move])
 useEffect(()=>{
    if(!active||wide||!synced||!canFollow||selection)return
    return pdf.current?.watchLine(page,(x,y)=>{
       if(performance.now()<hold.current)return
       const n=nearest(areas,x,y)
       if(n>=0)move(n)
    })
 },[active,wide,synced,canFollow,selection,pdf,page,areas,move])
 // In text mode there is one scroll container. Track the group just
 // below its header without walking the entire page on every scroll.
 useEffect(()=>{
    const host=view.current?.closest<HTMLElement>('.trans')
    if(!host||!active||!wide||rows.length<2)return
    const nodes=view.current!.querySelectorAll<HTMLElement>('[data-linked]')
    let frame=0
    const track=()=>{
       frame=0
       if(performance.now()<hold.current)return
       const y=host.getBoundingClientRect().top+Math.max(88,host.clientHeight*.23)
       let start=0,end=nodes.length
       while(start<end){
          const mid=(start+end)>>1
          if(nodes[mid].getBoundingClientRect().bottom<y)start=mid+1
          else end=mid
       }
       setPosition(host.scrollTop+host.clientHeight>=host.scrollHeight-2?nodes.length-1:Math.min(start,nodes.length-1))
    }
    const scroll=()=>{if(!frame)frame=requestAnimationFrame(track)}
    host.addEventListener('scroll',scroll,{passive:true})
    return ()=>{host.removeEventListener('scroll',scroll);cancelAnimationFrame(frame)}
 },[active,wide,rows])
 const step=useStable((d:number)=>{
    const n=current+d
    if(n<0||n>=rows.length)return
    hold.current=performance.now()+120
    if(!wide&&synced&&areas[n].length)seek(n)
    move(n,true,true)
 })
 useEffect(()=>{
    if(!active)return
    const key=(e:KeyboardEvent)=>{
      if(!e.altKey||e.ctrlKey||e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]')||!(e.key==='ArrowUp'||e.key==='ArrowDown'))return
      e.preventDefault();step(e.key==='ArrowUp'?-1:1)
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
 },[step,active])
 const groups=rows.some(t=>t.kind==='group')
 return <div ref={view} className={'linkedReading '+(wide?'linkedText':'linkedPaper')}>
   <div className={'linkedHead'+(tools?' withDock':'')}>
     <div className="linkedChoices" role="group" aria-label="双语联读版式">
       <button aria-pressed={!wide} onClick={()=>change('paper')}><FileText/>原版对照</button>
       <button aria-pressed={wide} onClick={()=>change('text')}><Columns2/>双栏文本</button>
     </div>
     {wide&&<span className="linkedSourceKey">{!finished?'接收中':groups?'按段落和章节分组':rows.length===1?rows[0].label:'逐段对照'}<i/>原文<span>与</span>{target}</span>}
     <div className="space"/>
     {!wide&&canFollow&&<button className="syncLine" aria-label="随原版滚动" aria-pressed={synced} onClick={()=>sync(!synced)} title="滚动 PDF 时，根据鼠标所在栏跟读">{synced&&<Check/>}跟读</button>}
     {rows.length>1&&<><Button label="上一组 Alt ↑" onClick={()=>step(-1)} disabled={!current}><ArrowUp/></Button>
       <output aria-label="当前对照组">{pad(current+1)} / {pad(rows.length)}</output>
       <Button label="下一组 Alt ↓" onClick={()=>step(1)} disabled={current>=rows.length-1}><ArrowDown/></Button></>}
     {tools}
   </div>
   <div className="linkedRows">
   {rows.map((r,i)=>{
     const title=(name+' · 第 '+page+' 页 · '+(r.label||'第 '+(i+1)+' 组')).slice(0,160)
     const valid=finished&&r.source.length<=24000&&r.output.length<=24000
     const value=finished?r.output:output
     return <article key={i} data-linked={i} aria-current={current===i?'true':undefined}
         className={'linkedRow '+r.kind+((r.label.startsWith('§ ')||/^[A-Z] [A-Z]/.test(r.source))&&r.source.length<95&&r.output.length<80?' isHeading':'')} onPointerDown={()=>move(i,false)}>
       <header>
        <button className="linkedLocate" aria-label={'定位第 '+(i+1)+' 组原文'} title={areas[i].length?'在 PDF 中定位并高亮':'返回原页'} onClick={()=>seek(i)}>
          <LocateFixed/>{pad(i+1)}{r.label&&<em>{r.label}</em>}
        </button>
        {r.kind==='group'&&<small title="段落边界不同，整组阅读">合并对照</small>}
        {r.kind==='table'&&<small title="表号及小数值一致，请对照原版核实单元格">{r.moved?'跨栏表格 · 按译文位置显示':'表号和数值已匹配'}</small>}
        <div className="space"/>
        {valid&&<Button label={'复制第 '+(i+1)+' 组双语'} onClick={()=>copy(r.source+'\n\n'+r.output)}><Copy/></Button>}
        {valid&&project&&<>
          <Button label={'保存第 '+(i+1)+' 组双语证据'} onClick={()=>show({view:'capture',seed:{kind:'evidence',paper,page,title,quote:r.source,body:r.output}})}><BookMarked/></Button>
          <Button label={'向 Codex 追问第 '+(i+1)+' 组'} onClick={()=>show({view:'capture',seed:{kind:'question',paper,page,title,quote:r.source,body:'请对照原文与译文核实数字、术语和假设，指出这部分对项目问题的意义与边界。\n\n'+r.output}})}><MessagesSquare/></Button>
        </>}
       </header>
       <div className="linkedOriginal" hidden={!wide}>
         {r.kind==='table'?<OriginalTable boxes={areas[i]} row={r} page={page} pdf={pdf}/>:<p dir="auto">{r.source}</p>}
       </div>
       <div className="linkedOutput">
         {finished?<TranslationText value={value}/>:<p dir="auto">{value||'等待译文…'}</p>}
       </div>
     </article>
   })}
   </div>
 </div>
}
