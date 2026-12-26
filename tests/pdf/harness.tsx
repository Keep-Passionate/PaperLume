import {useState,useRef,StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import {PdfView,type PdfHandle} from './pdf/PdfView'

const q=new URLSearchParams(location.search)
const url=q.has('broken') ? '/broken.pdf' : '/fixture.pdf'
const state:any={ready:null,selection:null,page:0,errors:[],search:null,scans:{}}
Object.assign(window,{state})
function Harness() {
  const ref=useRef<PdfHandle>(null)
  const [zoom,setZoom]=useState<any>('width')
  const [notes,setNotes]=useState<any[]>([])
  const [instance,reopen]=useState(0)
  Object.assign(window,{handle:ref,setZoom,setNotes,reopen})
  return <PdfView key={instance} ref={ref} initialPage={Number(q.get('page')||1)} zoom={zoom} url={url} notes={notes}
    onPage={p=>state.page=p} onReady={v=>state.ready=v} onNote={id=>state.note=id}
    onSelect={s=>state.selection=s} onError={s=>state.errors.push(s)}
    onSearch={s=>state.search=s} onZoom={setZoom} onZoomLevel={z=>state.zoom=z}
    onScan={(p,s)=>state.scans[p]=s} onExternalLink={url=>state.url=url} />
}

createRoot(document.getElementById('root')!).render(
  q.has('strict') ? <StrictMode><Harness/></StrictMode> : <Harness/>
)
