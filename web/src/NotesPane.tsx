import {memo,useEffect,useRef,useState,type RefObject} from 'react'
import {ChevronRight,Download,FilePenLine,Highlighter,Plus,Trash2,X} from 'lucide-react'
import {colors,exportPapers,useStable} from './bridge'
import {Button,Palette} from './ui'
import {hasConflict,isChanged,type useNoteDrafts} from './useNoteDrafts'
import type {Note,Paper} from './types'
import './notesDraft.css'

interface Props {
  shelf:ReturnType<typeof useNoteDrafts>
  paper:Paper
  onAdd:()=>void
  onSelect:(note:Note)=>void
  onLocate:(note:Note)=>void
  input:RefObject<HTMLTextAreaElement|null>
}

export function NotesPane({shelf,paper,onAdd,onSelect,onLocate,input}:Props) {
  const {book,notes,drafts,editor,pending,loaded,readError,writeError,busy}=shelf
  const list=useRef<HTMLDivElement>(null)
  const choose=useStable(onSelect)
  const draftIds=drafts.map(d=>d.note.id).filter(Boolean).sort().join('|')
  const [confirm,setConfirm]=useState<'delete'|'discard'|''>('')
  const current=editor?.note
  const dirty=!!editor&&isChanged(editor)
  const conflict=!!editor&&hasConflict(editor,notes)
  const others=drafts.filter(d=>d.key!==editor?.key)
  const canSave=!!current && !!(current.comment.trim()||current.text.trim()||current.rects.length)
    && current.comment.length<=256000 && !busy
  useEffect(()=>{
    setConfirm('')
    if (editor) list.current?.scrollTo(0,0)
  },[editor?.key])
  const submit=()=>{ if (canSave) void book.commit(conflict) }
  return <div className="bodyPane notes-pane" ref={list}>
    <div className="buttonRow">
      <button className="primary" disabled={!loaded} onClick={onAdd}><Plus/>写批注</button>
      <div className="space"/>
      <Button label="导出笔记" onClick={()=>exportPapers('md',[paper])}><Download/></Button>
    </div>
    {(readError||writeError)&&<div className="draft-warning" role="alert">
      <span>{readError||writeError}</span>
      <button className="link" onClick={()=>void (readError?book.load():book.flush())}>重试</button>
    </div>}
    {editor&&current&&<div className="draft" key={editor.key}>
      <div className="buttonRow">
        <button className="draft-locate" onClick={()=>onLocate(current)} title="定位到原文">第 {current.page} 页</button>
        <div className="space"/>
        <Palette options={colors} value={current.color} onChange={color=>{setConfirm('');book.edit({color})}}/>
        <Button label="收起编辑器并保留草稿" onClick={book.hide}><X/></Button>
      </div>
      {current.text&&<blockquote>{current.text}</blockquote>}
      <textarea aria-label="批注内容" rows={5} ref={input}
        placeholder="记录想法、疑问或关键证据…"
        value={current.comment}
        onChange={e=>{setConfirm('');book.edit({comment:e.target.value})}}
        onBlur={()=>void book.flush()}
        onKeyDown={e=>{
          if (e.nativeEvent.isComposing) return
          if ((e.ctrlKey||e.metaKey)&&(e.key==='Enter'||e.key.toLowerCase()==='s')) {
            e.preventDefault()
            submit()
          }
        }}/>
      {conflict&&<p className="draft-conflict">原批注已修改或移除。可以把这份草稿另存为新批注。</p>}
      {current.comment.length>256000&&<p className="draft-conflict">内容过长，请分成多条批注后保存。</p>}
      <div className="draft-state" role="status">
        {busy===editor.key?'正在处理批注…':dirty?(writeError?'草稿待重试':pending?'正在暂存…':'草稿已存到本机'):current.id?'编辑已保存的批注':'输入后自动保留草稿'}
      </div>
      <div className="buttonRow draft-actions">
        {dirty?<button className="draft-discard" disabled={!!busy} onClick={()=>{
          if (confirm==='discard') book.discard()
          else setConfirm('discard')
        }}>{confirm==='discard'?'确认丢弃':'丢弃草稿'}</button>:
        current.id&&!conflict?<button className="danger line" disabled={!!busy} title="删除批注" onClick={()=>{
          if (confirm==='delete') void book.remove()
          else setConfirm('delete')
        }}><Trash2/>{confirm==='delete'?'确认删除':'删除'}</button>:null}
        <div className="space"/>
        {confirm?<button className="secondary" onClick={()=>setConfirm('')}>取消</button>:
          !conflict&&<button className="secondary" onClick={book.hide}>收起</button>}
        <button className="primary" disabled={!canSave} title="Ctrl + Enter" onClick={submit}>
          {conflict?'另存为新批注':'保存'}
        </button>
      </div>
    </div>}
    {others.length>0&&<section className="draft-list" aria-label="保留的草稿">
      <h4>继续编辑 <small>{others.length}</small></h4>
      {others.map(item=><button key={item.key} onClick={()=>{
        book.resume(item)
        onLocate(item.note)
        requestAnimationFrame(()=>input.current?.focus())
      }}>
        <FilePenLine/><small>第 {item.note.page} 页</small>
        <span>{item.note.comment.trim()||item.note.text||'待修改的批注'}</span><ChevronRight/>
      </button>)}
    </section>}
    {!current&&!others.length&&!notes.length&&loaded&&<div className="empty"><Highlighter/>选中文字后，点击颜色即可高亮</div>}
    <SavedNotes notes={notes} disabled={!loaded} selected={current?.id} draftIds={draftIds} choose={choose}/>
  </div>
}

const SavedNotes=memo(function SavedNotes({notes,disabled,selected,draftIds,choose}:{
  notes:Note[]; disabled:boolean; selected?:string; draftIds:string; choose:(note:Note)=>void
}) {
  const markers=new Set(draftIds.split('|'))
  return <>{notes.map(n=><button disabled={disabled} key={n.id}
    className={'extract '+(selected===n.id?'chosen':'')} onClick={()=>choose(n)}>
    <div><span style={{background:n.color}}/>第 {n.page} 页 <span>·</span> {new Date(n.createdAt).toLocaleDateString()}
      <div className="space"/>{markers.has(n.id)&&<small>草稿</small>}<FilePenLine size={14}/>
    </div>
    {n.text&&<blockquote>{n.text}</blockquote>}{n.comment&&<p>{n.comment}</p>}
  </button>)}</>
})
