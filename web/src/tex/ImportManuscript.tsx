import {useMemo,useState} from 'react'
import {Feather,FilePlus2,LockKeyhole} from 'lucide-react'
import {call,explain,notify} from '../bridge'
import {lab,useDesk} from '../lab/types'
import {saveBeforeClose} from '../writing/closing'
import {Modal} from '../ui'
import {importTex} from './article'

export function ImportManuscript({source}:{source:{title:string;text:string}}){
 const desk=useDesk()
 const [pending,busy]=useState(false),[issue,fail]=useState('')
 const draft=useMemo(()=>{
   try{return {item:importTex(source.text,source.title)}}
   catch(e){return {message:explain(e)}}
 },[source])
 const close=()=>{if(!pending)desk.show()}
 async function create(attach:boolean){
   const d=draft.item
   if(!d||pending)return
   busy(true)
   try{
     await saveBeforeClose()
     await call('saveDraft',{id:d.id,revision:0,content:JSON.stringify(d)})
     if(attach&&desk.active){
       try{await lab('assign',{project:desk.active.id,draft:d.id})}
       catch{notify('已保存独立稿件，暂未关联项目。')}
     }
     desk.write(d.id,d.active,true)
     void desk.refresh().catch(e=>notify(explain(e)))
   }catch(e){fail(explain(e))}finally{busy(false)}
 }
 const item=draft.item
 return <Modal title="导入 LaTeX 为新手稿" close={close}>
  <div className="wsForm texGuide">
    <strong className="wsPath">{item?.title||source.title}</strong>
    {item&&<>
      <div className="wsPreview">
        <b>{item.sections.length} 节正文 · {item.bibOrder?.length||0} 条内嵌参考文献</b>
        <p>{item.sections.map(s=>s.name).slice(0,12).join('　/　')}{item.sections.length>12?' …':''}</p>
      </div>
      <p className="wsFine">将提取标题、署名和正文。保留原文件与当前稿件，外部题录需另行附加 .bib 文件。自定义导言区、图片与子文件不会自动载入。</p>
      <button className="primary" disabled={pending} onClick={()=>create(false)}><FilePlus2/>保存为独立手稿</button>
      {desk.active&&<><button className="secondary" disabled={pending} onClick={()=>create(true)}><Feather/>加入 {desk.active.title}</button>
      <p className="wsPolicy"><LockKeyhole/>加入项目后，Codex 可按章节读取正文并提交修改建议。独立手稿只在研光可见。</p></>}
    </>}
    {(issue||draft.message)&&<div className="wsWarn">{issue||draft.message}</div>}
  </div>
 </Modal>
}
