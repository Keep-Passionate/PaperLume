import {useMemo,useState} from 'react'
import {ArrowRight,ChevronLeft,ChevronRight,GitCommitHorizontal,ShieldCheck} from 'lucide-react'
import {Button,Modal} from '../ui'
import type {Preview} from '../writing/Sources'
import {lineChanges,contextRows} from './lineChanges'
import './snapshot.css'

export type SnapshotPair={before:Preview;after:Preview}
export type Changes={previous:string;head:string;entries:{path:string;status:'modified'|'added'|'removed'}[];truncated:boolean}
export function SnapshotDiff({pair:{before,after},pick,close,branches=false}:{pair:SnapshotPair;branches?:boolean;pick:(file:Preview,line:number)=>void;close:()=>void}){
 const [offset,page]=useState(0)
 const [wide,expand]=useState(false)
 const diff=useMemo(()=>lineChanges(before.text,after.text),[before,after])
 const changes=useMemo(()=>contextRows(diff),[diff])
 const plus=diff.filter(line=>!line.before).length,minus=diff.filter(line=>!line.after).length
 const view=wide?diff:changes
 const count=130
 const step=(offset:number)=>{
   page(offset)
   document.querySelector('.snapLines')?.scrollTo({top:0})
 }
 const shortened=before.truncated||after.truncated
 const redacted=before.redacted+after.redacted
 const previous=branches?'项目分支':'上次提交',current=branches?'对照分支':'当前提交'
 return <Modal title={branches?'分支之间的差异':'两次同步之间的变化'} wide close={close}>
  <div className="wsForm gitViewer">
   <div className="wsBetween"><strong className="wsPath">{after.path}</strong>
    <span className="wsCommit"><GitCommitHorizontal/>{before.commit.slice(0,7)}<ArrowRight/>{after.commit.slice(0,7)}</span>
   </div>
   <div className="snapBar">
    <b className="now">+{plus}</b><b className="old">−{minus}</b>
    <label className="labCheck"><input type="checkbox" checked={wide} onChange={e=>{expand(e.target.checked);step(0)}}/>显示完整上下文</label>
    <span className="space"/>
    <Button label="上一段变化" disabled={!offset} onClick={()=>step(Math.max(0,offset-count))}><ChevronLeft/></Button>
    <small>{view.length?Math.floor(offset/count)+1:0} / {Math.ceil(view.length/count)}</small>
    <Button label="下一段变化" disabled={offset+count>=view.length} onClick={()=>step(offset+count)}><ChevronRight/></Button>
   </div>
   <div className="snapLines">
     {!plus&&!minus&&!wide?<div className="labBlank">两份文件能预览的正文相同，文件格式或隐藏部分可能发生了变化。</div>:
     view.slice(offset,offset+count).map((row,i)=>{
       if('hidden' in row)return <div key={i} className="snapGap">其余 {row.hidden} 行一致</div>
       const old=!row.after,added=!row.before
       return <button key={i} className={old?'old':added?'now':'same'} onClick={()=>pick(old?before:after,row.after||row.before)}
          title={'选择'+(old?previous:current)+'第 '+(row.after||row.before)+' 行'}>
          <span>{row.before||''}</span><span>{row.after||''}</span><i>{old?'−':added?'+':''}</i>
          <code>{row.text||' '}</code>
        </button>
      })}
   </div>
   {(!!redacted||shortened)&&<p className="wsNote">仅比较可预览的正文。{redacted?'共隐藏 '+redacted+' 行疑似凭据。':''}{shortened?'部分内容因长度限制已省略。':''}</p>}
   <p className="wsNote">点击一行即可摘录对应版本。左列为{previous}的行号，右列为{current}的行号。</p>
   <div className="wsBetween">
     <button className="secondary" onClick={()=>pick(before,1)}>查看{previous}</button>
     <button className="primary" onClick={()=>pick(after,1)}>查看{current}<ArrowRight/></button>
   </div>
  </div>
 </Modal>
}
