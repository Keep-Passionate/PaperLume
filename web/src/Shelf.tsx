import {memo,useContext,useMemo,useState,type CSSProperties} from 'react'
import {ArrowRight,BookOpen,BookOpenText,ChevronLeft,ChevronRight,Network,Sparkles} from 'lucide-react'
import {Reading,citation} from './catalog'
import type {Paper} from './types'
import {Scenery} from './Scenes'
import {Button} from './ui'

type SpotlightProps={
  library:Paper[];last?:Paper;theme:string;open:(paper:Paper,page?:number)=>void
  sample:()=>void
}
export function Spotlight({library,last,theme,open,sample}:SpotlightProps){
 const {catalog,graph}=useContext(Reading)
 const [pick,setPick]=useState('')
 const queue=useMemo(()=>{
    const present=library.filter(p=>p.hasPdf&&p.id!==last?.id)
    const ranked=present.filter(p=>catalog[p.id]&&p.status!=='read').sort((a,b)=>catalog[a.id].rank-catalog[b.id].rank)
    const stars=present.filter(p=>p.starred&&p.status!=='read')
    const unfinished=present.filter(p=>p.status!=='read')
    return [...new Set([...(last?[last]:[]),...ranked,...stars,...unfinished,...present])].slice(0,5)
 },[library,last,catalog])
 const idx=Math.max(0,queue.findIndex(p=>p.id===pick))
 const item=queue[idx]
 const resume=!!item?.openedAt
 const guide=item&&catalog[item.id]
 const start=resume?item.page:guide?.jumps?.[0]?.page||1
 const lead=resume?['第 '+item.page+' 页'+(item.pages?' / 共 '+item.pages+' 页':''),item.authors.split(';')[0]].filter(Boolean)
   :guide?.subtitle?[guide.code,guide.subtitle]:guide?.jumps?.length?[guide.code,'建议先读 '+guide.jumps.map(j=>'P'+j.page).join('、')]:[item?.authors||'从第 1 页开始阅读']
 const navigate=(step:number)=>setPick(queue[(idx+step+queue.length)%queue.length].id)
 return <section onPointerMove={e=>{
    const r=e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--drift',(e.clientX-r.left-r.width/2)*.009+'px')
 }} onPointerLeave={e=>e.currentTarget.style.setProperty('--drift','0px')} className={'banner '+(item?(!resume&&guide?.headline?'intro editorial':'story'):'intro')}>
    <Scenery theme={theme}/>
    <div className="bannerText" key={item?.id??'welcome'}>
    {item?<><div className="eyebrow">
       <span className="featureTag">{resume?<BookOpen/>:<Sparkles/>}{resume?'继续阅读':'今日精读'}</span>
       {(item.venue||item.year)&&<strong>{citation(item)}</strong>}
      </div>
      <h2 title={item.title}>{!resume&&guide?.headline||item.title}</h2>
      <p className="lead" title={lead.join(' · ')}>{lead.join('　·　')}</p>
      <div className="buttonRow">
        <button className="primary" onClick={()=>open(item,start)}>{resume?'接着读':'开始精读'} <ArrowRight/></button>
        <button className="seeGraph" onClick={()=>graph(item)}><Network/>查看关系</button>
      </div>
    </>:<>
      <div className="eyebrow"><BookOpenText/>PAPERLUME　/　阅读空间</div>
      <h2>从一篇论文开始</h2>
      <p>双击选择段落，翻译原文，标记值得重读的地方。</p>
      <button className="primary" onClick={sample}>打开示例论文 <ArrowRight/></button>
    </>}
    </div>
    {queue.length>1&&<div className="turner">
     <Button label="上一篇推荐" onClick={()=>navigate(-1)}><ChevronLeft/></Button>
     <div className="turns">{queue.map((paper,n)=><button key={paper.id} title={paper.title} aria-label={'切换到 '+paper.title} aria-current={n===idx} onClick={()=>setPick(paper.id)}><i/></button>)}</div>
     <Button label="下一篇推荐" onClick={()=>navigate(1)}><ChevronRight/></Button>
    </div>}
 </section>
}

const inks=[
 ['#0b4745','#218478','#e4c16f'],['#293268','#647bc4','#ffc489'],
 ['#823723','#db8054','#fbda93'],['#583d6b','#987aab','#f7cadc'],
 ['#1e4867','#509abc','#ffdd9b'],['#485031','#8f9d6b','#f7cf96'],
 ['#4c333a','#aa6668','#ffdbb1'],['#224560','#427182','#95e0d6']
]
const lines=Array.from({length:9},(_,i)=>i)
function sun(x:number,y:number,r:number){return <circle cx={x} cy={y} r={r} fill="var(--foil)"/>}
// Reuse four vector plates and eight palettes across all rows. They are decorative, not PDF previews.
export const PrintPlates=memo(function PrintPlates(){
 return <svg width="0" height="0" aria-hidden="true" className="plates">
  <defs>
   <symbol id="pl-ridge" viewBox="0 0 80 104">
    {sun(51,47,16)}
    <path d="M0 55L19 45L46 68L77 37L83 38V104H0" fill="var(--wash)"/>
    <path d="M0 78L16 56L28 64L45 51L56 65L74 55L80 58V104H0" fill="var(--ink)" opacity=".85"/>
    {lines.map(i=><path key={i} d={'M-2 '+(78+3*i)+'Q24 '+(62+3*i)+' 44 '+(79+2*i)+'T95 '+(60+4*i)} stroke="#fff" strokeOpacity=".45" fill="none"/>)}
   </symbol>
   <symbol id="pl-sky" viewBox="0 0 80 104">
    <circle cx="52" cy="69" r="30" fill="var(--wash)"/>
    <g transform="rotate(-38 47 64)" stroke="white" strokeOpacity=".65" fill="none">
      <ellipse cx="46" cy="67" rx="52" ry="13"/>
      <ellipse cx="46" cy="67" rx="52" ry="17"/>
      <ellipse cx="46" cy="67" rx="52" ry="32"/>
    </g>
    {sun(43,58,13)}{sun(16,48,2.6)}{sun(65,65,3)}
    <path d="M62 29l2 5 5 2-5 2-2 6-2-6-5-2 5-2Z" fill="#fff"/>
   </symbol>
   <symbol id="pl-hall" viewBox="0 0 80 104">
    {sun(62,38,12)}
    <path d="M11 110V67a28 28 0 0 1 56 0V110" fill="var(--ink)"/>
    {lines.slice(0,6).map(i=><path key={i} d={'M'+(11+3*i)+' 110V67a'+(28-3*i)+' '+(28-3*i)+' 0 0 1 '+(56-6*i)+' 0V110'} fill="none" stroke="var(--foil)" opacity=".75"/>)}
    <path d="M-4 102L79 77V104H0" fill="var(--wash)"/>
   </symbol>
   <symbol id="pl-moon" viewBox="0 0 80 104">
    {sun(42,70,26)}
    {lines.map(i=><path key={i} stroke="var(--ink)" strokeWidth="2" d={'M0 '+(68+3.4*i)+'h80'}/>)}
    <path d="M-3 82Q35 63 83 45V104H-3" fill="var(--ink)" opacity=".6"/>
    <path d="M21 104V61L47 34L74 61V104Z" fill="none" stroke="#fff" strokeWidth="1.4"/>
   </symbol>
  </defs>
 </svg>
})
export const Cover=memo(function Cover({paper,index,code}:{paper:Paper;index:number;code?:string}){
 const [ink,wash,foil]=inks[index%inks.length]
 const label=(paper.venue.split(/[\s(]/)[0].slice(0,8)||code?.slice(0,7)||'PAPER').toUpperCase()
 return <span className="folio" style={{'--ink':ink,'--wash':wash,'--foil':foil} as CSSProperties} aria-hidden="true">
   <svg viewBox="0 0 80 104" preserveAspectRatio="none">
    <use href={'#pl-'+['ridge','sky','hall','moon'][index%4]}/>
    <text x="12" y="17" fill="white" fontFamily="Georgia,serif" fontSize={label.length>6?10:12} fontWeight="bold">{label}</text>
    <text x="12" y="30" fill="var(--foil)" fontFamily="Segoe UI,sans-serif" fontSize="10" letterSpacing="1">{paper.year?.slice(0,4)||'· · ·'}</text>
   </svg>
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
