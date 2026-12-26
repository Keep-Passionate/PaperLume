import {useEffect,useState} from 'react'
import {ArrowUpRight,BookOpen,MessagesSquare} from 'lucide-react'
import type {Paper} from '../types'
import {explain} from '../bridge'
import {lab,useDesk} from './types'
import type {PageIntent} from './usePageIntent'
import './brief.css'

type Note={question:string;why:string;caution:string;page:number;revision:number;excerpt:string;stale:boolean}
type Props={paper:Paper;anticipate?:PageIntent;dismiss?:()=>void;go?:(n:number,text?:string)=>void}

export function ProjectBrief({paper,dismiss,go,anticipate}:Props){
 const {active,overview,show,open}=useDesk()
 const project=active?.id
 const hint=overview?.project.id===project?overview?.questions?.[paper.id]:undefined
 const key=[project,paper.id,hint?.revision].join('/')
 const [result,set]=useState<{key:string;brief?:Note;error?:string}>()
 useEffect(()=>{
   if(!project||!hint)return
   let live=true
   void lab<{brief?:Note}>('readingBrief',{paper:paper.id,project})
     .then(({brief})=>{if(live)set({key,brief})})
     .catch(e=>{if(live)set({key,error:explain(e)})})
   return ()=>{live=false}
 },[key])
 if(!active||!hint)return null
 const current=key===result?.key?result:undefined
 const data=current?.brief
 function read(){
   if(!data?.page)return
   if(go){go(data.page,data.excerpt);return}
   dismiss?.()
   open(paper,data.page,undefined,undefined,data.excerpt?{highlight:data.excerpt}:undefined)
 }
 function ask(){
   if(!data||!active)return
   dismiss?.()
   show({view:'capture',seed:{project,kind:'question',paper:paper.id,page:data.page||undefined,quote:data.excerpt,
     title:data.question,body:'围绕「'+active.title+'」核查这个问题。\n'+data.why+'\n\n要留意的局限\n'+data.caution+
     (data.page?'\n\n请从本机第 '+data.page+' 页出发，核实原文和实验条件。':'\n\n请先核实全文来源并标明可核查的范围。')+
     '用中文说明证据、仍缺的对照和可行的下一步，把结论回复到这条问题。'}})
 }
 return <div className="readingPrompt">
  <div className="readingPromptHead"><span>{active.title}</span><i/>项目导读</div>
  <h4>{data?.question||hint.question}</h4>
  {current?.error&&<p role="alert">{current.error}</p>}
  {data&&<>
   <p>{data.why}</p>
   <div className="readingCaution"><b>留意</b>{data.caution}</div>
   {data.stale&&<div className="readingCaution">本地文件已变化，起读页需要重新核对。</div>}
   {data.excerpt&&<details className="readingLine"><summary>核对原句</summary><q>{data.excerpt}</q></details>}
   <div className="readingActions">
    {data.page>0&&paper.hasPdf&&!data.stale&&<button onPointerEnter={e=>anticipate?.(e,paper,data.page)} onClick={read}><BookOpen/>从第 {data.page} 页读起<ArrowUpRight/></button>}
    <button onClick={ask}><MessagesSquare/>追问 Codex</button>
   </div>
  </>}
 </div>
}
