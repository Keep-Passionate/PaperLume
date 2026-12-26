import {useContext,useMemo,useState} from 'react'
import {ArrowUpRight,BookOpen,Check,ChevronsUpDown,Copy,ExternalLink,FileDiff,Scale,TrendingUp} from 'lucide-react'
import {Reading,short,sourceLink,citation} from '../catalog'
import {call,copy} from '../bridge'
import {type RecordItem,type ReviewContext,type ReviewPanel,type WordingSource,useDesk} from './types'
import {wordDiff} from './wordDiff'
import './revision.css'

export const letter=(value:number)=>String.fromCharCode(64+value)
function Reference({source,restore}:{source:WordingSource;restore:ReviewPanel}){
 const {projectPapers,open}=useDesk()
 const {catalog}=useContext(Reading)
 const paper=projectPapers.find(p=>p.id===source.paper)
 const url=source.link||(paper&&sourceLink(paper,catalog))||''
 const available=paper?.hasPdf&&(!source.page||source.page<=paper.pages)
 return <div className="reviewRef">
   <header>
    {paper&&<button title={paper.title} disabled={!available} onClick={()=>open(paper,source.page||undefined,undefined,restore)}>
      <BookOpen/><b>{short(paper,catalog)}</b>{source.page?'第 '+source.page+' 页':''}{available&&<ArrowUpRight/>}
    </button>}
    {paper&&<small>{citation(paper)}</small>}
    {!paper&&source.paper&&<small>本项目中已无这篇论文</small>}
    <div className="space"/>
    {url&&<button title={url} onClick={()=>call('link',{url})}><ExternalLink/>查看原文</button>}
   </header>
   <p>{source.why}</p>
 </div>
}
type Props={record:RecordItem;target?:ReviewContext;choice:number;choose:(n:number)=>void;diff:boolean;showDiff:(v:boolean)=>void;restore:ReviewPanel}
export function RevisionPanel({record:r,target,choice,choose,diff,showDiff,restore}:Props){
 const [near,expand]=useState(false)
 const options=r.variants||[]
 const item=options[choice-1]
 const text=item?.text||r.body
 const words=useMemo(()=>diff?wordDiff(r.quote,text):[],[r.quote,text,diff])
 return <div className="reviewOptions">
   {!!options.length&&<p className="reviewAim">{r.body}</p>}
   {target&&<div className="reviewContext">
     {target.match?<button type="button" aria-expanded={near} onClick={()=>expand(!near)}>
       <span>{target.heading} · 第 {target.line} 行</span>
       <small>第 {target.revision} 版</small><i/>{near?'收起上下文':'看上下文'}<ChevronsUpDown/>
     </button>:<p className="labMessage">{target.problem}</p>}
   </div>}
   <div className="reviewOld">
     <div className="reviewTitle">原文<span className="space"/>
       <button aria-pressed={diff} onClick={()=>showDiff(!diff)}><FileDiff/>{diff?'隐藏改动':'显示改动'}</button></div>
     <blockquote className="labQuote">
       {near&&target?.before&&<span className="reviewNearby">{target.before}</span>}
       {diff?words.map((v,i)=>v.change==='add'?null:v.change==='remove'?<del key={i}>{v.text}</del>:v.text):r.quote}
       {near&&target?.after&&<span className="reviewNearby">{target.after}</span>}
     </blockquote>
   </div>
   {!!options.length&&<div className="reviewPick" role="group" aria-label="切换建议写法">
     {options.map((v,i)=><button title={v.label} key={i} aria-pressed={i+1===choice} onClick={()=>choose(i+1)}>
       <code>{letter(i+1)}</code><b>{v.label}</b>{r.chosen===i+1&&<Check/>}
     </button>)}
   </div>}
   <div key={choice} className="reviewChoice">
     <div className="reviewTitle">
       {item?letter(choice)+' · '+item.label:'建议写法'}
       {!!r.chosen&&r.chosen===choice&&<em>已采纳</em>}
       <span className="space"/>
       <button onClick={()=>copy(text)}><Copy/>复制写法</button>
     </div>
     <p className="labProse labNew">{diff?words.map((v,i)=>v.change==='remove'?null:v.change==='add'?<ins key={i}>{v.text}</ins>:v.text):text}</p>
     {item&&<>
       <p className="reviewChinese">{item.chinese}</p>
       <div className="reviewReasons">
         <div><b><TrendingUp/>优点</b><p>{item.strength}</p></div>
         <div><b><Scale/>局限</b><p>{item.limit}</p></div>
       </div>
       {item.sources.length>0&&<div className="reviewSources">
         <h4>写法与证据出处</h4>
         {item.sources.map((s,i)=><Reference key={i} source={s} restore={restore}/>)}
       </div>}
     </>}
   </div>
 </div>
}
