import {memo,useContext,useMemo,useState,useRef,type CSSProperties} from 'react'
import {ArrowRight,BookOpen,BookOpenText,ChevronLeft,ChevronRight,Network,PanelRightOpen,MoveHorizontal,Sparkles} from 'lucide-react'
import {Reading,citation} from './catalog'
import type {Paper} from './types'
import {Flow} from './Scenes'
import {Button} from './ui'

type SpotlightProps={
 library:Paper[];last?:Paper;open:(paper:Paper,page?:number)=>void
 sample:()=>void;peek:(p:Paper)=>void
}
export function Spotlight({library,last,open,sample,peek}:SpotlightProps){
 const {catalog,graph}=useContext(Reading)
 const drag=useRef<{id:number;x:number;y:number}|null>(null)
 const [pick,setPick]=useState('')
 const queue=useMemo(()=>{
    const present=library.filter(p=>p.hasPdf&&p.id!==last?.id)
    const ranked=present.filter(p=>catalog[p.id]&&p.status!=='read').sort((a,b)=>catalog[a.id].rank-catalog[b.id].rank)
    const stars=present.filter(p=>p.starred&&p.status!=='read')
    const unfinished=present.filter(p=>p.status!=='read')
    return [...new Set([...(last?[last]:[]),...ranked,...stars,...unfinished,...present])].slice(0,5)
 },[library,last,catalog])
 const idx=Math.max(0,queue.findIndex(p=>p.id===pick))
 const item=queue[idx],resume=!!item?.openedAt,guide=item&&catalog[item.id]
 const start=resume?item.page:guide?.jumps?.[0]?.page||1
 const lead=resume?['第 '+item.page+' 页'+(item.pages?' / 共 '+item.pages+' 页':''),item.authors.split(';')[0]].filter(Boolean).join('　·　')
   :guide?.subtitle||(guide?.jumps?.length?'建议先读 '+guide.jumps.map(j=>'P'+j.page).join('、'):item?.authors||'从第 1 页开始阅读')
 const navigate=(step:number)=>{if(queue.length>1)setPick(queue[(idx+step+queue.length)%queue.length].id)}
 const headline=guide?.headline||item?.title
 return <section className={'banner '+(guide?.headline||!item?'intro':'story')}>
    <Flow index={idx}/>
    {queue.length>1&&<div className="flowGesture" role="group" aria-label="拖动或使用左右方向键切换精读论文" tabIndex={0}
       onPointerDown={e=>{
         if(e.button!==0||!e.isPrimary)return
         drag.current={x:e.clientX,y:e.clientY,id:e.pointerId}
         e.currentTarget.setPointerCapture(e.pointerId)
       }}
       onPointerUp={e=>{
         if(drag.current?.id!==e.pointerId)return
         const dx=e.clientX-drag.current.x,dy=e.clientY-drag.current.y
         if(Math.abs(dx)>32&&Math.abs(dx)>Math.abs(dy))navigate(dx>0?-1:1)
         drag.current=null
       }}
       onLostPointerCapture={()=>{drag.current=null}}
       onKeyDown={e=>{
         if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();navigate(e.key==='ArrowLeft'?-1:1)}
       }}><span><MoveHorizontal/>拖动切换</span></div>}
    <div className="bannerText" key={item?.id??'welcome'} aria-live="polite">
    {item?<><div className="eyebrow">
       <span className="featureTag">{resume?<BookOpen/>:<Sparkles/>}{resume?'继续阅读':'今日精读'}</span>
       <i/>{guide?.code&&<strong>{guide.code}</strong>}
       {(item.venue||item.year)&&<span>{citation(item)}</span>}
      </div>
      <h2 title={item.title}><button onClick={()=>peek(item)} title="预览论文">{headline}</button></h2>
      <p className="lead" title={lead}>{lead}</p>
      <div className="buttonRow">
        <button className="primary" onClick={()=>open(item,start)}>{resume?'接着读':'开始精读'}<ArrowRight/></button>
        <button className="seeGraph" onClick={()=>peek(item)}><PanelRightOpen/>速览</button>
        <button className="seeGraph jumpGraph" onClick={()=>graph(item)}><Network/>查看关系</button>
      </div>
    </>:<>
      <div className="eyebrow"><BookOpenText/>研光 PAPERLUME　/　阅读空间</div>
      <h2>从一篇论文开始</h2>
      <p className="lead">双击一段文字，翻译、高亮或写下你的想法。</p>
      <button className="primary" onClick={sample}>打开示例论文 <ArrowRight/></button>
    </>}
    </div>
    {queue.length>1&&<div className="turner" aria-label="精读队列">
     <span>{String(idx+1).padStart(2,'0')}</span>
     <div className="turns">{queue.map((paper,n)=><button key={paper.id} title={paper.title} aria-label={'切换到 '+paper.title} aria-current={n===idx} onClick={()=>setPick(paper.id)}><i/></button>)}</div>
     <span>{String(queue.length).padStart(2,'0')}</span>
     <Button label="上一篇推荐" onClick={()=>navigate(-1)}><ChevronLeft/></Button>
     <Button label="下一篇推荐" onClick={()=>navigate(1)}><ChevronRight/></Button>
    </div>}
 </section>
}


// A small printed jacket is generated for each paper. A stable hash keeps
// the same edition, palette and line drawing when the ordering changes.
const colors=['#586875','#816456','#677965','#505967','#60586a','#636d68','#886b46','#3f5b64']
export const Cover=memo(function Cover({paper}:{paper:Paper;index:number}){
 const n=paper.title.split('').reduce((i,c)=>((i*31)+c.charCodeAt(0))>>>0,37)
 const label=(paper.venue.split(/[\s(]/)[0].slice(0,7)||'PDF').toUpperCase()
 const h=(n%11)*4
 return <span className="folio" style={{'--tint':colors[n%colors.length]} as CSSProperties} aria-hidden="true">
   <svg viewBox="0 0 48 62" className="folioArt" fill="none">
    {Array.from({length:11},(_,i)=>{
       const y=34+i*2
       return <path key={i} d={'M -2 '+(y-h*.21)+' Q '+(7+i)+' '+(14+h*.62+i*4)+' '+(24+h*.15)+' '+(y+6-h*.37)+' T 53 '+(y-10+h*.37)}/>
    })}
   </svg>
   <span className="foilText">{label}</span><span className="foilYear">{paper.year.slice(0,4)}</span>
 </span>
})
export function LibraryStatus({count,finished,open}:{count:number;finished:number;open:()=>void}){
 const progress=count?Math.round(finished/count*100):0
 return <button className="shelfProgress" title={'已读完 '+finished+' 篇，查看本地数据目录'} onClick={open}>
  <svg viewBox="0 0 40 40" aria-hidden="true">
   <circle cx="20" cy="20" r="17" pathLength="100" className="track"/>
   <circle cx="20" cy="20" r="17" pathLength="100" className="meter" strokeDasharray={progress+' 100'}/>
   <path d="M10.8 13.5q5.5-.5 9.2 2.2q3.7-2.7 9.2-2.2v12q-5-.7-9.2 2q-4-2.7-9.2-2Z M20 16V27" strokeWidth="1.6"/>
  </svg>
  <span><b>本地文献库<i/></b><small>已读完 {finished} / {count} 篇</small></span><ChevronRight/>
 </button>
}
