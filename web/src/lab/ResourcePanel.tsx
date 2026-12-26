import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {Archive,ArrowUpRight,BookMarked,BookOpen,Boxes,Check,Clipboard,Code2,Database,FilePlus2,FileText,Image,Link2,Loader2,Plus,Presentation,Undo2} from 'lucide-react'
import {Button,Select} from '../ui'
import {call,copy,explain,notify} from '../bridge'
import type {Paper} from '../types'
import {lab,useDesk} from './types'
import {Sheet,Busy,Blank,useAction} from './Sheet'
import './resources.css'

const View=lazy(()=>import('./ResourceReader'))
const Code=lazy(()=>import('./ResourceCode'))
const pinned=/^https:\/\/github\.com\/[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_.-]{1,100}\/tree\/([a-f0-9]{40})\/?$/
const kinds={slides:'报告幻灯片',poster:'会议海报',appendix:'附录',code:'代码',data:'数据',other:'其他'}
const icons={slides:Presentation,poster:Image,appendix:FileText,code:Code2,data:Database,other:Boxes}
export type Resource={id:string;kind:keyof typeof kinds;title:string;summary:string;url:string;pages:number;added:string;archived:boolean;link:string}
export function ResourcePanel({paper,focus,create=false}:{paper?:Paper;focus?:string;create?:boolean}){
 const desk=useDesk()
 const id=paper?.id
 const [rows,load]=useState<Resource[]>(),[showAll,toggle]=useState(false),[view,read]=useState('')
 const [editing,form]=useState(create),[kind,type]=useState<keyof typeof kinds>('appendix')
 const [title,name]=useState(''),[url,link]=useState(''),[summary,note]=useState('')
 const [pulse,focusOn]=useState(''),[message,warn]=useState('')
 const {busy,run,error}=useAction()
 const lead=useRef(focus),seq=useRef(0)
 async function reload(){
   if(!id)return
   const request=++seq.current
   const resources=await lab<Resource[]>('resources',{paper:id})
   if(seq.current!==request)return
   load(resources);warn('')
   const row=resources.find(t=>t.id===lead.current)
   if(row){
     focusOn(row.id)
     if(row.archived)toggle(true)
     else if(row.pages)read(row.id)
     lead.current=undefined
   }
 }
 useEffect(()=>{void reload().catch(e=>warn(explain(e)));return ()=>{seq.current++}},[id,desk.revision])
 useEffect(()=>{
   if(!pulse||view||editing)return
   const frame=requestAnimationFrame(()=>document.querySelector('[data-resource="'+pulse+'"]')?.scrollIntoView({block:'nearest'}))
   return ()=>cancelAnimationFrame(frame)
 },[pulse,view,editing,rows])
 if(!paper||paper.deletedAt)return <Sheet title="补充资料"><Blank>请先恢复对应的论文。</Blank></Sheet>
 const selected=rows?.find(r=>r.id===view&&!r.archived)
 if(selected)return <Suspense fallback={<Sheet title="补充资料"><Busy/></Sheet>}>
     {selected.kind==='code'?<Code paper={paper} row={selected} back={()=>{focusOn(view);read('')}}/>:
      <View paper={paper} row={selected} back={()=>{focusOn(view);read('')}}/>}
 </Suspense>

 const disabled=busy||!title.trim()||!url.trim()||!summary.trim()
 const count=rows?.filter(t=>t.archived).length
 const visible=rows?.filter(t=>showAll||!t.archived)
 function save(file:boolean,row?:Resource){
   void run(async()=>{
     const fields={action:'resource',paper:id,kind:row?.kind||kind,title:row?.title||title,
       url:row?.url||url,summary:row?.summary||summary}
     const result=await call<{resource:string;duplicate:boolean;attached:boolean}|null>(file?'pickResource':'workspace',fields)
     if(!result)return
     form(false);name('');link('');note('');focusOn(result.resource)
     await Promise.all([reload(),desk.refresh()])
     notify(result.attached?'补充 PDF 已复制到本机':result.duplicate?'已保留原有记录':'已保存公开来源')
   })
 }
 function archive(row:Resource){
   void run(async()=>{
     await lab('archiveResource',{paper:id,id:row.id,archived:!row.archived})
     await Promise.all([reload(),desk.refresh()])
     if(row.archived)focusOn(row.id)
   })
 }
 if(editing)return <Sheet title="添加补充资料" changed={!!(title||url||summary)} back={{view:'resources',paper:paper.id}}
     foot={<>
       <button className="secondary" onClick={()=>save(false)} disabled={disabled}><Link2/>保存链接</button>
       {kind!=='data'&&kind!=='code'&&<button className="primary" onClick={()=>save(true)} disabled={disabled}><FilePlus2/>附加 PDF 并保存</button>}
     </>}>
     <strong className="resourcePaper">{paper.title}</strong>
     <label className="labField">资料类型<Select label="资料类型" options={kinds} value={kind} onChange={v=>type(v as keyof typeof kinds)}/></label>
     <label className="labField">标题<input placeholder="例如，作者报告中的方法图" value={title} maxLength={240} onChange={e=>name(e.target.value)} data-focus/></label>
     <label className="labField">公开来源<input type="url" autoComplete="off" spellCheck={false} placeholder="https://" maxLength={1800} value={url} onChange={e=>link(e.target.value)}/></label>
     <label className="labField">阅读提示<textarea placeholder="它能说明什么？还需对照正文的哪一处？" value={summary} rows={4} maxLength={2600} onChange={e=>note(e.target.value)}/></label>
     <p className="labHint">请只添加可共享的公开资料。共读这篇论文的项目和已连接的 Codex 均可看到题名、链接与阅读提示。补充 PDF 单独存放，不更改正文或它的页码。</p>
     {error}
 </Sheet>
 return <Sheet title="补充资料" wide actions={<button className="secondary" onClick={()=>create?form(true):desk.show({view:'resources',paper:paper.id,create:true})} disabled={busy}><Plus/>添加资料</button>}
    foot={<>
      {!!count&&<button className="labOption" onClick={()=>toggle(!showAll)}><Archive/>{showAll?'收起归档':'查看归档 '+count}</button>}
      <div className="space"/>
      {paper.hasPdf?<button className="primary" onClick={()=>desk.open(paper)}><BookOpen/>打开论文正文</button>:<span className="labHint">正文尚未收录</span>}
    </>}>
     <div className="resourceIntro">
      <h3 className="resourcePaper">{paper.title}</h3>
      <p>补充资料使用独立页码。引用结论时，请核对正式论文。</p>
     </div>
     {error}{message&&<div className="labMessage">{message}</div>}
     {!rows&&!message?<Busy/>:visible&&!visible.length?<Blank>可以在这里保存会议海报、报告、附录或公开的代码和数据链接。</Blank>:null}
     <div className="resourceList">{visible?.map(row=>{
       const Icon=icons[row.kind]
       const source=new URL(row.url)
       const revision=row.kind==='code'?row.url.match(pinned)?.[1]:undefined
       return <article key={row.id} data-resource={row.id} className={(row.archived?'archived ':'')+(pulse===row.id?'target':'')}>
         <div className="resourceType"><Icon/>{kinds[row.kind]}<i/> {source.hostname}
          {row.pages>0&&<span><Check/>本地 PDF · {row.pages} 页</span>}
          {revision&&<span title={revision}>固定提交 <code>{revision.slice(0,8)}</code></span>}
         </div>
         <h3>{row.title}</h3>
         <p>{row.summary}</p>
         <footer>
           {!row.archived&&row.pages>0&&<button className="secondary" onClick={()=>read(row.id)}><BookMarked/>查看资料</button>}
           {!row.archived&&revision&&<button className="secondary" title="匿名读取该提交的文件目录，点开文件时才读取内容" onClick={()=>read(row.id)}><Code2/>阅读代码</button>}
           <button title={row.url} className="labOption" onClick={()=>call('link',{url:row.url})}><ArrowUpRight/>原始来源</button>
           {!row.archived&&!row.pages&&row.kind!=='code'&&row.kind!=='data'&&
             <button className="labOption" onClick={()=>save(true,row)} disabled={busy}><FilePlus2/>附加 PDF</button>}
           <div className="space"/>
           <Button label="复制研光资料链接" onClick={()=>copy(row.link)}><Clipboard/></Button>
           <Button label={row.archived?'恢复资料':'归档资料'} disabled={busy} onClick={()=>archive(row)}>
              {busy?<Loader2 className="spin"/>:row.archived?<Undo2/>:<Archive/>}
           </Button>
         </footer>
       </article>
     })}</div>
 </Sheet>
}
