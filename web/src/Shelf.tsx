import {memo,useContext,useMemo,useState,type CSSProperties} from 'react'
import {ArrowRight,BookOpen,BookOpenText,ChevronLeft,ChevronRight,Network,Sparkles} from 'lucide-react'
import {Reading,citation} from './catalog'
import type {Paper} from './types'
import {Prism} from './Scenes'
import {Button} from './ui'

type SpotlightProps={
 library:Paper[];last?:Paper;open:(paper:Paper,page?:number)=>void
 sample:()=>void
}
export function Spotlight({library,last,open,sample}:SpotlightProps){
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
 const item=queue[idx],resume=!!item?.openedAt,guide=item&&catalog[item.id]
 const start=resume?item.page:guide?.jumps?.[0]?.page||1
 const lead=resume?['第 '+item.page+' 页'+(item.pages?' / 共 '+item.pages+' 页':''),item.authors.split(';')[0]].filter(Boolean).join('　·　')
   :guide?.subtitle||(guide?.jumps?.length?'建议先读 '+guide.jumps.map(j=>'P'+j.page).join('、'):item?.authors||'从第 1 页开始阅读')
 const navigate=(step:number)=>setPick(queue[(idx+step+queue.length)%queue.length].id)
 const headline=guide?.headline||item?.title
 return <section className={'banner '+(guide?.headline||!item?'intro':'story')}>
    <Prism/>
    <div className="bannerText" key={item?.id??'welcome'}>
    {item?<><div className="eyebrow">
       <span className="featureTag">{resume?<BookOpen/>:<Sparkles/>}{resume?'继续阅读':'今日精读'}</span>
       <i/>{guide?.code&&<strong>{guide.code}</strong>}
       {(item.venue||item.year)&&<span>{citation(item)}</span>}
      </div>
      <h2 title={item.title}>{headline}</h2>
      <p className="lead" title={lead}>{lead}</p>
      <div className="buttonRow">
        <button className="primary" onClick={()=>open(item,start)}>{resume?'接着读':'开始精读'}<ArrowRight/></button>
        <button className="seeGraph" onClick={()=>graph(item)}><Network/>查看关系</button>
      </div>
    </>:<>
      <div className="eyebrow"><BookOpenText/>研光 PAPERLUME　/　阅读空间</div>
      <h2>从一篇论文开始</h2>
      <p className="lead">双击一段文字，翻译、高亮或写下你的想法。</p>
      <button className="primary" onClick={sample}>打开示例论文 <ArrowRight/></button>
    </>}
    </div>
    {queue.length>1&&<div className="turner">
     <span>{String(idx+1).padStart(2,'0')}</span>
     <div className="turns">{queue.map((paper,n)=><button key={paper.id} title={paper.title} aria-label={'切换到 '+paper.title} aria-current={n===idx} onClick={()=>setPick(paper.id)}><i/></button>)}</div>
     <span>{String(queue.length).padStart(2,'0')}</span>
     <Button label="上一篇推荐" onClick={()=>navigate(-1)}><ChevronLeft/></Button>
     <Button label="下一篇推荐" onClick={()=>navigate(1)}><ChevronRight/></Button>
    </div>}
 </section>
}

const colors=['#64bdff','#b8a5ff','#ff9b88','#6de7ec','#fbb47b','#9abfff','#f992d9','#5cdbc0']
export const Cover=memo(function Cover({paper,index}:{paper:Paper;index:number}){
 const n=index%8
 const label=(paper.venue.split(/[\s(]/)[0].slice(0,7)||'PDF').toUpperCase()
 return <span className="folio" style={{'--tile-x':(n%4)*33.333+'%','--tile-y':n<4?'0%':'100%','--tint':colors[n]} as CSSProperties} aria-hidden="true">
   <span className="folioArt"/><span className="foilText">{label}</span>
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
