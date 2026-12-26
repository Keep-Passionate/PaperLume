import {useMemo,useState} from 'react'
import {BookMarked,Check} from 'lucide-react'
import {Modal} from '../ui'
import {explain} from '../bridge'
import type {Draft,LocalRef} from '../writing/document'
import {candidates} from './attach'

type Props={source:{title:string;text:string};d:Draft;slots:Map<string,LocalRef>;close:()=>void;save:(items:LocalRef[])=>Promise<void>}
export function AddBib({source,d,slots,save,close}:Props){
 const [issue,fail]=useState(''),[pending,busy]=useState(false)
 const result=useMemo(()=>{
   try{return {data:candidates(source.text,slots,d.sections)}}
   catch(e){return {error:explain(e)}}
 },[source,slots,d.sections])
 const data=result.data
 const [filter,limit]=useState(!!data?.matched.length)
 const list=(filter?data?.matched:data?.all)||[]
 async function apply(){
   if(!list.length||pending)return
   busy(true);fail('')
   try{
     if((d.localRefs||[]).length+list.length>3000||JSON.stringify(list).length>1300000)
       throw Error('可选“仅正文已引用”或分批整理较小的文献集，再附加到手稿。')
     await save(list)
   }catch(e){fail(explain(e))}finally{busy(false)}
 }
 return <Modal title="附加 BibTeX 题录" close={close} wide>
   <div className="wsForm texGuide">
     <strong className="wsPath">{source.title}.bib</strong>
     {data&&<>
       <p>已读到 {data.all.length} 条可添加题录，{data.matched.length} 条对应正文引用。相同键名的已有题录保留原样。</p>
       <div className="wsChips"><button className={filter?'active':''} onClick={()=>limit(true)}>仅正文已引用 {data.matched.length}</button>
         <button className={filter?'':'active'} onClick={()=>limit(false)}>全部可添加 {data.all.length}</button></div>
       <div className="wsPreview">
        {list.slice(0,50).map(r=><div key={r.key}><code>{r.key}</code><p>{r.title}</p></div>)}
        {list.length>50&&<small>另有 {list.length-50} 条可用</small>}
        {!list.length&&<p>此范围内没有新题录。</p>}
       </div>
       {!!data.conflict.length&&<div className="wsWarn">已跳过标题或标识不一致的同名键　{data.conflict.slice(0,10).join('、')}</div>}
       {!!(data.repeat+data.unavailable.length)&&<small>已跳过 {data.repeat} 个重复键、{data.unavailable.length} 条缺标题、键名异常或内容过长的题录。</small>}
       <div className="wsPolicy"><BookMarked/>仅附在这篇手稿中，保留原引用键。忽略文件路径与私人笔记，不改动论文库。</div>
     </>}
     {(result.error||issue)&&<div className="wsWarn">{result.error||issue}</div>}
     <div className="wsBetween"><button className="secondary" onClick={close}>取消</button>
       <button className="primary" disabled={!list.length||pending} onClick={apply}><Check/>附加 {list.length} 条</button></div>
   </div>
 </Modal>
}
