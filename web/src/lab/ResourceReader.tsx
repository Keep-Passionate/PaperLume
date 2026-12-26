import {useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,BookMarked,ChevronLeft,ChevronRight,Copy,MessagesSquare,Minus,Plus,Scan} from 'lucide-react'
import {PdfView,type PdfHandle,type PdfSelection} from '../pdf/PdfView'
import {call,copy,notify} from '../bridge'
import {Button} from '../ui'
import type {Paper} from '../types'
import {useDesk} from './types'
import {Sheet} from './Sheet'
import type {Resource} from './ResourcePanel'

const empty:never[]=[]
export default function ResourceReader({paper,row,back}:{paper:Paper;row:Resource;back:()=>void}){
 const doc=useRef<PdfHandle>(null)
 const [zoom,setZoom]=useState<number|'width'|'page'>('page')
 const [level,scale]=useState(1),[page,at]=useState(1)
 const [sel,selected]=useState<PdfSelection|null>(null)
 const desk=useDesk()
 const member=desk.overview?.papers.includes(paper.id)
 function capture(ask:boolean){
    if(sel&&sel.text.length>24000){notify('请选择较短的段落。');return}
    const mention='补充资料《'+row.title+'》第 '+(sel?.page||page)+' 页'
    desk.show({view:'capture',seed:{kind:ask?'question':'evidence',paper:paper.id,link:row.url,
      title:mention.slice(0,190),quote:sel?.text,
      body:mention+'，页码仅指该资料。\n'+(ask?'请核对这里的论点与正文的关系，说明可支持的结论和仍需查看的原文。':row.summary)}})
 }
 return <Sheet title={row.title} wide close={back}
   actions={<button className="labOption" onClick={back}><ArrowLeft/>资料列表</button>}
   foot={<><b className="resourceSource" title={paper.title}>补充资料 · 独立页码</b><span className="space"/>
    {sel&&<button className="secondary" onClick={()=>copy(sel.text)}><Copy/>复制选文</button>}
    {member&&<>
     <button className="secondary" onClick={()=>capture(false)}><BookMarked/>存为证据</button>
     <button className="primary" onClick={()=>capture(true)}><MessagesSquare/>问 Codex</button>
    </>}</>}>
    <div className="resourceViewer">
     <div className="resourceControls">
       <Button label="补充资料上一页" disabled={page===1} onClick={()=>doc.current?.goTo(page-1)}><ChevronLeft/></Button>
       <span>{page} / {row.pages}</span>
       <Button label="补充资料下一页" disabled={page===row.pages} onClick={()=>doc.current?.goTo(page+1)}><ChevronRight/></Button>
       <div className="space"/>
       <Button label="缩小" onClick={()=>setZoom(Math.max(.2,level*.83))}><Minus/></Button>
       <button onClick={()=>setZoom('width')} title="适应宽度">{Math.round(level*100)}%</button>
       <Button label="放大" onClick={()=>setZoom(Math.min(5,level*1.2))}><Plus/></Button>
       <Button label="显示整页" onClick={()=>setZoom('page')}><Scan/></Button>
       <div className="space"/>
       <button onClick={()=>call('link',{url:row.url})}>来源<ArrowUpRight/></button>
     </div>
     <PdfView ref={doc} url={'https://papers.paperlume.invalid/'+row.id+'.pdf'} initialPage={1} notes={empty}
       onReady={()=>{}} onError={notify} onPage={at} onNote={()=>{}} onSelect={selected}
       onZoomLevel={scale} onZoom={setZoom} zoom={zoom}/>
   </div>
 </Sheet>
}
