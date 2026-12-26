import {useEffect,useMemo,useState} from 'react'
import {Archive,ArchiveRestore,Check,ChevronRight,Copy,Download,FilePlus2,FileText,History,Loader2,Plus,ShieldCheck,Undo2} from 'lucide-react'
import {call,copy,explain,notify} from '../bridge'
import {Button,Modal} from '../ui'
import {dateLabel,gist,hydrate,wordCount,type Draft,type DraftInfo,type Snapshot} from './document'
import type {Editor} from './useManuscript'

import {manuscript,manuscriptMarkdown,typeset,references} from '../tex/article'
import type {Paper} from '../types'
import type {Catalog} from '../catalog'
type Props={papers:Paper[];catalog:Catalog;panel:'drafts'|'versions'|'export';d:Draft;busy:boolean;editor:Editor;close:()=>void}
const labels={drafts:'我的稿件',versions:'版本记录',export:'导出论文'}
export function DraftDialog({d,papers,catalog,editor,busy,panel,close}:Props){
 const [list,refresh]=useState<DraftInfo[]>(),[versions,load]=useState<Snapshot[]>(),[error,fail]=useState('')
 const [old,show]=useState<Draft>(),[archived,archive]=useState(false),[working,wait]=useState(false)
 const [format,pick]=useState<'docx'|'md'|'tex'|'zip'|'bib'>('docx')
 const refs=useMemo(()=>references(d,papers,catalog),[d,papers,catalog])
 const record=useMemo(()=>panel==='export'?manuscript(d,refs):{sections:[],references:[],title:'',byline:''},[panel,d,refs])
 async function update(){
   try{
     await editor.flush()
     if(panel==='drafts')refresh(await call<DraftInfo[]>('drafts'))
     if(panel==='versions')load(await call<Snapshot[]>('draftVersions',{id:d.id}))
   }catch(e){fail(explain(e))}
 }
 useEffect(()=>{void update()},[])
 async function toggle(doc:DraftInfo){
  if(working)return
  wait(true)
  try{
   await call('archiveDraft',{id:doc.id,archived:!doc.archived})
   if(doc.id===d.id){await editor.load(undefined,true);close()}
   else await update()
   notify(doc.archived?'已恢复稿件':'已归档，仍可从稿件列表恢复')
  }catch(e){fail(explain(e))}finally{wait(false)}
 }
 async function open(id?:string){
   if(busy||working)return
   wait(true)
   try{
    if(id!==d.id)await editor.load(id)
    close()
   }finally{wait(false)}
 }
 async function read(version:string){
   try{show(hydrate(d.id,await call<string>('draftVersion',{id:d.id,version})))}
   catch(e){fail(explain(e))}
 }
 async function restore(){
   if(!old)return
   wait(true)
   try{
     editor.edit(old,'恢复旧版前')
     await editor.flush()
     close();notify('已恢复稿件，之前的版本也已保留')
   }catch(e){fail(explain(e))}finally{wait(false)}
 }
 async function save(){
   if(working)return
   wait(true);fail('')
   try{
    await editor.flush()
    let saved
    if(format==='tex'||format==='zip'||format==='bib'){
      const source=typeset(d,papers,catalog)
      saved=await call('texSave',{format,layout:source.layout,body:source.body,bib:source.bib})
    }else saved=await call('exportManuscript',{format,record})
    if(saved){notify('已导出本地论文');close()}
   }catch(e){fail(explain(e))}finally{wait(false)}
 }
 const files=list?.filter(x=>x.archived===archived)
 return <Modal title={labels[panel]} close={close} wide={panel!=='drafts'}><div className="wsForm draftManager">
   {error&&<div className="wsWarn">{error}</div>}
   {busy&&panel!=='export'&&<p className="wsNote">正在为当前稿件生成建议。你可以继续编辑，停止生成后可切换稿件或恢复旧版。</p>}
   {panel==='drafts'&&<>
     <div className="wsBetween"><div className="wsChips"><button className={!archived?'active':''} onClick={()=>archive(false)}>在写</button><button className={archived?'active':''} onClick={()=>archive(true)}>已归档</button></div>
     <button className="primary" disabled={busy||working} onClick={()=>open()}><Plus/>新建稿件</button></div>
     {!files&&!error&&<Loader2 className="spin"/>}
     {files?.map(item=><div className="wsDraftRow" key={item.id}>
       <button disabled={busy||working||archived} onClick={()=>open(item.id)}>
        <FileText/><div><strong>{item.title}</strong><span>{dateLabel(item.updated)} · 版本 {item.revision}</span></div>
        {item.id===d.id&&<Check/>}
       </button>
       <Button label={archived?'恢复稿件':'归档稿件'} disabled={working||busy} onClick={()=>toggle(item)}>{archived?<ArchiveRestore/>:<Archive/>}</Button></div>)}
     {!files?.length&&!!files&&<p className="wsNote">这里还没有稿件。</p>}
    </>}
   {panel==='versions'&&<>
    {!old&&<><p className="wsFine">采纳、恢复或删除章节前自动保存，另有定期编辑快照。每篇保留最近 30 份。</p>
     {!versions&&!error&&<Loader2 className="spin"/>}
     {!!versions&&!versions.length&&<p className="wsNote">继续编辑后会在这里保存历史版本。</p>}
     {versions?.map(v=><div className="wsDraftRow" key={v.id}><button onClick={()=>read(v.id)}><History/><div><strong>{v.label}</strong><span>{dateLabel(v.saved)} · 版本 {v.revision}</span></div><ChevronRight/></button></div>)}</>}
     {old&&<>
       <strong className="wsPath">{old.title||'未命名稿件'}</strong>
       <p>{old.question||'未填写研究问题'}</p>
       <div className="wsPreview">{old.sections.map(s=><div key={s.id}><b>{s.name} · {wordCount(s.text)} 字词</b><p>{s.text||s.goal}</p></div>)}</div>
       <p className="wsFine">恢复会同时替换当前简报、提纲和正文，恢复前会自动留存一份快照。</p>
       <div className="wsBetween"><button className="secondary" onClick={()=>show(undefined)}>返回记录</button>
       <button className="primary" disabled={busy||working} onClick={restore}><Undo2/>恢复该版本</button></div>
     </>}
   </>}
   {panel==='export'&&<>
     <div className="wsChips exportChoices">{(['docx','md','tex','bib','zip'] as const).map(f=>
     <button key={f} className={format===f?'active':''} onClick={()=>pick(f)}>{({docx:'Word',md:'Markdown',tex:'LaTeX',bib:'BibTeX',zip:'源码包'})[f]}</button>)}</div>
     <div className="wsPreview"><strong className="wsPath">{record.title}</strong>
       {record.sections.map((s,i)=><div key={i}><b>{s.name}</b><p>{gist(s.text,140)}</p></div>)}
       {!record.sections.length&&<p>稿件还没有正文。先到正文章节写下一段，或采纳一条写法。</p>}
     </div>
     <p className="wsFine">包含 {record.sections.length} 节正文与 {record.references.length} 条引用。{format==='tex'||format==='zip'?'保留公式，按内置 XeLaTeX 模板排版。':format==='bib'?'仅包含已匹配的参考文献。':'公式保留为可编辑的 LaTeX 文本。'}</p>
     {d.sections.some(s=>s.text.includes('\\includegraphics'))&&format!=='bib'&&<div className="wsFine">{format==='zip'?'附带正文中的本机插图。':'当前格式仅保留插图的源码。选择“源码包”可附带图片，或到 LaTeX 面板保存带图 PDF。'}</div>}
     {!!refs.missing.length&&<div className="wsWarn">以下引用尚未匹配，导出时会保留原键名。{refs.missing.join('、').slice(0,240)}</div>}
     <div className="wsPolicy"><ShieldCheck/>不附带研究简报、未引用的参考、私库摘录和建议历史。请在共享前复核正文与引用。</div>
     <div className="wsBetween"><button className="secondary" disabled={!record.sections.length} onClick={()=>copy(manuscriptMarkdown(record))}><Copy/>复制 Markdown</button>
       <button className="primary" disabled={working||!record.sections.length||(format==="bib"&&!record.references.length)} onClick={save}><Download/>另存为 .{format}</button></div>
    </>}
 </div></Modal>
}
