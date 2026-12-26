import {useMemo,useSyncExternalStore} from 'react'
import {call,explain,notify} from './bridge'
import type {Note} from './types'

export interface NoteDraft {
  key:string
  note:Note
  base?:{comment:string;color:string}
}
interface Snapshot {
  notes:Note[]
  drafts:NoteDraft[]
  editor:NoteDraft|null
  loaded:boolean
  readError:string
  writeError:string
  pending:boolean
  busy:string
}

const books=new Map<string,NoteBook>()
const sorted=(notes:Note[])=>notes.sort((a,b)=>a.page-b.page||a.createdAt.localeCompare(b.createdAt))
const fromNote=(note:Note):NoteDraft=>({
  key:note.id||crypto.randomUUID(),
  note,
  base:note.id?{comment:note.comment,color:note.color}:undefined
})
export function isChanged({note,base}:NoteDraft) {
  return base?note.color!==base.color||note.comment!==base.comment:!!(note.text||note.comment||note.rects.length)
}

function sameSource(a:Note,b:Note) {
  return a.paperId===b.paperId && a.id===b.id && a.createdAt===b.createdAt && a.page===b.page &&
    a.text===b.text && JSON.stringify(a.rects)===JSON.stringify(b.rects)
}
function sameCommit(draft:NoteDraft,note:Note) {
  return sameSource(draft.note,note) && draft.note.comment===note.comment && draft.note.color===note.color
}
export function hasConflict(draft:NoteDraft,notes:Note[]) {
  if (!draft.note.id) return false
  const saved=notes.find(n=>n.id===draft.note.id)
  return !saved || !sameSource(draft.note,saved) ||
    saved.comment!==draft.base?.comment || saved.color!==draft.base?.color
}

function unpack(raw:string,paperId:string):NoteDraft[] {
  if (!raw) return []
  const stored=JSON.parse(raw)
  if (stored?.version!==1 || !Array.isArray(stored.drafts)) throw Error('草稿格式无法识别')
  const seen=new Set<string>()
  for (const draft of stored.drafts) {
    const n=draft?.note,base=draft?.base
    if (!draft?.key || typeof draft.key!=='string' || seen.has(draft.key) || !n || n.paperId!==paperId ||
        typeof n.id!=='string' || typeof n.comment!=='string' || typeof n.text!=='string' ||
        typeof n.color!=='string' || typeof n.createdAt!=='string' || !Number.isInteger(n.page) || n.page<1 ||
        !Array.isArray(n.rects) || n.rects.some((r:Note['rects'][number])=>!r ||
          ![r.x,r.y,r.w,r.h].every(Number.isFinite)) ||
        (n.id && (typeof base?.comment!=='string' || typeof base?.color!=='string'))) {
      throw Error('草稿内容不完整')
    }
    seen.add(draft.key)
  }
  return stored.drafts
}

// Shared by successive mounts of one paper. Late writes can only affect their
// own paper and captured item, including when an editor is hidden or replaced.
class NoteBook {
  private data:Snapshot={notes:[],drafts:[],editor:null,loaded:false,readError:'',writeError:'',pending:false,busy:''}
  private listeners=new Set<()=>void>()
  private key:string
  private loading=false
  private timer?:number
  private next:string|null=null
  private writing?:Promise<void>
  private saves=new Set<string>()
  private settled=new Set<()=>void>()
  private temporaryOK=true
  constructor(private paperId:string) { this.key='draft.'+paperId }
  snapshot=()=>this.data
  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener)
    if (!this.data.loaded && !this.data.readError) void this.load()
    return ()=>{
      this.listeners.delete(listener)
      if (!this.listeners.size) { void this.flush(); this.release() }
    }
  }
  private release() {
    if (!this.loading && !this.data.busy && !this.saves.size) {
      for (const resolve of this.settled) resolve()
      this.settled.clear()
    }
    // Defer one turn to avoid discarding the store during StrictMode remounts.
    queueMicrotask(()=>{
      if (!this.listeners.size && !this.loading && !this.data.busy && !this.saves.size && !this.writing &&
          (this.next===null || this.temporaryOK) && books.get(this.paperId)===this) {
        books.delete(this.paperId)
      }
    })
  }
  private publish(patch:Partial<Snapshot>) {
    this.data={...this.data,...patch}
    for (const listener of this.listeners) listener()
  }
  load=async()=>{
    if (this.loading || this.data.loaded) return
    this.loading=true
    this.publish({readError:''})
    try {
      const [notes,raw]=await Promise.all([
        call<Note[]>('notes',{paperId:this.paperId}),
        call<string>('getSetting',{key:this.key}),
      ])
      this.publish({notes:sorted(notes)})
      let recovery:string|null=null
      try { recovery=localStorage.getItem(this.key) } catch { this.temporaryOK=false }
      const candidates=unpack(recovery??raw,this.paperId)
      // If the process closed after a successful update but before clearing
      // its draft, avoid presenting an already committed edit as a conflict.
      const drafts=candidates.filter(d=>!d.note.id || !notes.some(n=>sameCommit(d,n)))
      this.publish({drafts,editor:drafts[0]??null,loaded:true})
      if (recovery!==null || drafts.length!==candidates.length) this.persist(drafts,true)
    } catch (error) {
      this.publish({readError:'未能读取本地批注和草稿。'+explain(error)})
    } finally { this.loading=false; this.release() }
  }

  private persist(drafts:NoteDraft[],immediate=false) {
    const raw=JSON.stringify({version:1,drafts})
    this.next=raw
    // Keep an emergency copy until SQLite acknowledges exactly this revision.
    // Empty drafts also leave a tombstone until acknowledged.
    try { localStorage.setItem(this.key,raw); this.temporaryOK=true }
    catch { this.temporaryOK=false }
    this.publish({drafts,pending:true,writeError:''})
    window.clearTimeout(this.timer)
    if (immediate || !this.temporaryOK || !this.listeners.size) void this.flush()
    else this.timer=window.setTimeout(()=>void this.flush(),200)
  }
  flush=async():Promise<void>=>{
    window.clearTimeout(this.timer)
    if (this.writing) return this.writing
    if (this.next===null) return
    // A single writer preserves input order even when the native bridge
    // completes messages out of order. Coalesce edits during a slow write.
    this.writing=this.writeLatest()
    try { await this.writing }
    finally {
      this.writing=undefined
      if (this.next!==null && !this.data.writeError) await this.flush()
      this.release()
    }
  }
  async finish() {
    // Closing can race the saveNote response. Persist the draft first, then
    // wait for any note mutation and the resulting cleanup of its draft.
    await this.flush()
    while (this.loading || this.data.busy || this.saves.size) {
      await new Promise<void>(resolve=>this.settled.add(resolve))
    }
    if (this.writing || this.next!==null && !this.data.writeError) await this.flush()
  }
  private async writeLatest() {
    while (this.next!==null) {
      const raw=this.next
      this.next=null
      try {
        if (raw.length>2*1024*1024) throw Error('草稿合计过大，请先保存部分批注。')
        await call('setting',{key:this.key,value:this.data.drafts.length?raw:''})
        if (this.next===null) {
          try { if (localStorage.getItem(this.key)===raw || !this.temporaryOK) localStorage.removeItem(this.key) }
          catch { /* SQLite is already durable. */ }
          this.publish({pending:false,writeError:''})
        }
      } catch (error) {
        if (this.next!==null) continue
        this.next=raw
        const warning=this.temporaryOK?'草稿暂存在本机，尚未写入文献库。':'草稿未能写入磁盘，请勿关闭。'
        this.publish({pending:false,writeError:warning+explain(error)})
        notify(warning)
        break
      }
    }
  }

  open=(note:Note)=>{
    if (!this.data.loaded || note.paperId!==this.paperId) return
    const prior=note.id?this.data.drafts.find(d=>d.note.id===note.id):undefined
    const editor=prior??fromNote(note)
    this.publish({editor})
    if (!note.id && isChanged(editor)) this.track(editor)
  }
  resume=(draft:NoteDraft)=>this.publish({editor:draft})
  hide=()=>{
    this.publish({editor:null})
    void this.flush()
  }
  edit=(patch:Partial<Pick<Note,'comment'|'color'>>)=>{
    const current=this.data.editor
    if (!current) return
    this.track({...current,note:{...current.note,...patch}})
  }
  private track(editor:NoteDraft) {
    this.publish({editor})
    const rest=this.data.drafts.filter(d=>d.key!==editor.key)
    if (isChanged(editor)) this.persist([editor,...rest])
    else if (rest.length!==this.data.drafts.length) this.persist(rest)
  }
  discard=()=>{
    const current=this.data.editor
    if (!current || this.data.busy===current.key) return
    this.publish({editor:null})
    this.persist(this.data.drafts.filter(d=>d.key!==current.key),true)
  }

  private upsert(note:Note) {
    this.publish({notes:sorted([...this.data.notes.filter(n=>n.id!==note.id),note])})
  }
  private async verify(draft:NoteDraft) {
    if (!draft.note.id) return true
    const saved=await call<Note[]>('notes',{paperId:this.paperId})
    if (!hasConflict(draft,saved)) return true
    const current=saved.find(n=>n.id===draft.note.id)
    if (current) this.upsert(current)
    else this.publish({notes:this.data.notes.filter(n=>n.id!==draft.note.id)})
    notify('原批注已更新或删除。草稿保留，可另存为新批注。')
    return false
  }

  commit=async(asNew=false)=>{
    const draft=this.data.editor
    if (!draft || this.data.busy) return
    this.publish({busy:draft.key})
    try {
      if (!asNew && !await this.verify(draft)) return
      const note=asNew?{...draft.note,id:'',createdAt:''}:draft.note
      const result=await call<Note>('saveNote',{note})
      this.upsert(result)
      const current=this.data.editor
      const changed=this.data.drafts.find(d=>d.key===draft.key)
      const rest=this.data.drafts.filter(d=>d.key!==draft.key)
      const live=current?.key===draft.key?current:changed
      if (live && live!==draft) {
        // Preserve text typed while a save was in flight; subsequent saves
        // should update the new note rather than create a duplicate.
        const pending={...fromNote(result),key:draft.key}
        pending.note={...result,comment:live.note.comment,color:live.note.color}
        if (current?.key===draft.key) this.publish({editor:pending})
        if (isChanged(pending)) rest.unshift(pending)
      } else if (current?.key===draft.key) this.publish({editor:null})
      this.persist(rest,true)
      notify('批注已保存')
    } catch (error) { notify('批注保存失败。'+explain(error)) }
    finally { this.publish({busy:''}); this.release() }
  }

  remove=async()=>{
    const draft=this.data.editor
    if (!draft?.note.id || this.data.busy || isChanged(draft)) return
    this.publish({busy:draft.key})
    try {
      if (!await this.verify(draft)) return
      await call('removeNote',{id:draft.note.id})
      const current=this.data.editor
      this.publish({notes:this.data.notes.filter(n=>n.id!==draft.note.id),
        editor:current?.key===draft.key && !isChanged(current)?null:current})
      notify('批注已删除')
    } catch (error) { notify('删除失败。'+explain(error)) }
    finally { this.publish({busy:''}); this.release() }
  }

  // A quick highlight or a saved translation never owns the note editor.
  quickSave=async(note:Note)=>{
    if (note.paperId!==this.paperId || !this.data.loaded) return
    const key=JSON.stringify(note)
    if (this.saves.has(key)) return
    this.saves.add(key)
    try {
      const result=await call<Note>('saveNote',{note})
      this.upsert(result)
      notify(note.comment?'译文已存为笔记':'高亮已保存')
    } catch (error) {
      this.persist([fromNote(note),...this.data.drafts],true)
      notify('未保存为批注，内容已保留在草稿中。'+explain(error))
    } finally { this.saves.delete(key); this.release() }
  }
}

export function useNoteDrafts(paperId:string) {
  const book=useMemo(()=>{
    let book=books.get(paperId)
    if (!book) { book=new NoteBook(paperId); books.set(paperId,book) }
    return book
  },[paperId])
  return {book,...useSyncExternalStore(book.subscribe,book.snapshot)}
}

export async function flushDrafts() {
  await Promise.all([...books.values()].map(book=>book.finish()))
}
