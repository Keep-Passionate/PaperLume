import {lazy,Suspense,useContext,useMemo,useEffect,useRef,useState} from 'react'
import {MessagesSquare,Search,Archive,ArrowUpRight,BookMarked,BookOpen,Boxes,Check,Clipboard,Code2,Database,FilePlus2,FileText,Image,Link2,Loader2,Plus,Presentation,Undo2} from 'lucide-react'
import {Reading,short} from '../catalog'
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

import {startResources,recentResources,type Attachment} from './resourcePage'
const ordered=['','code','data','poster','slides','appendix','other'] as const
export function ProjectResources(){
 const {active,projectPapers,revision,show,open}=useDesk()
 const index=useMemo(()=>new Map(projectPapers.map(p=>[p.id,p])),[projectPapers])
 const {catalog}=useContext(Reading)
 const [kind,set]=useState<(typeof ordered)[number]>(''),[query,find]=useState('')
 const [rows,load]=useState<Attachment[]|undefined>(()=>recentResources(active!.id,revision,projectPapers)?.rows?.slice(0,24)),[limit,increase]=useState(24),[end,done]=useState(false)
 const [error,fail]=useState(''),[reading,choose]=useState<Attachment>()
 const restore=useRef('')
 const page=Math.floor((limit-1)/24)
 const q=query.trim()
 useEffect(()=>{
   let alive=true
   done(false);fail('')
   const fetch=async()=>{
     const result=await (!q&&!kind&&!page?startResources(active!.id,revision,projectPapers):lab<Attachment[]>('resources',{project:active!.id,query:q,kind,offset:page*24,limit:25}))
     if(!alive)return
     done(result.length<25)
     load(prior=>page&&prior?[...prior.slice(0,page*24),...result.slice(0,24)]:result.slice(0,24))
   }
   const run=()=>void fetch().catch(e=>{if(alive)fail(explain(e))})
   const handle=q&&!page?window.setTimeout(run,62):0
   if(!handle)run()
   return ()=>{alive=false;clearTimeout(handle)}
 },[active?.id,revision,page,q,kind])
 useEffect(()=>{increase(24)},[revision])
 useEffect(()=>{
   if(reading||!restore.current)return
   const row=document.querySelector<HTMLElement>('[data-supplement="'+restore.current+'"]')
   if(row){row.scrollIntoView({block:'center'});row.querySelector('button')?.focus({preventScroll:true});restore.current=''}
 },[reading,rows])
 const paper=reading?index.get(reading.paper):undefined
 const back=()=>{restore.current=reading!.id;choose(undefined)}
 if(reading&&paper&&rows?.some(r=>r.id===reading.id))return <Suspense fallback={<Sheet title="项目资料"><Busy/></Sheet>}>
    {reading.kind==='code'?<Code paper={paper} row={reading} back={back}/>:<View paper={paper} row={reading} back={back}/>}
 </Suspense>
 const more=!end&&rows?.length===limit
 return <Sheet title="项目资料" wide actions={<button className="secondary" onClick={()=>show({view:'capture',seed:{kind:'task',title:'查找项目论文的公开资料',body:'请先核对论文标题和作者，再找官方代码、数据集或补充材料。标注版本、来源链接和能核对的结论。查重后把新资料放入对应论文。'}})}><MessagesSquare/>交给 Codex</button>}>
   <div className="suppFilter">
     <label><Search/><input data-focus placeholder="查找论文、仓库、数据集或阅读提示" aria-label="搜索项目资料" value={query} maxLength={240}
       onChange={e=>{increase(24);find(e.target.value)}}/></label>
     <div>{ordered.map(k=><button key={k} aria-pressed={k===kind} onClick={()=>{increase(24);set(k)}}>{k?kinds[k]:'全部'}</button>)}</div>
   </div>
   {error?<p className="error">{error}</p>:!rows?<Busy/>:!rows.length?<Blank>{q||kind?'没有匹配的项目资料。':'打开一篇论文，添加代码、数据、幻灯片或附录。'}</Blank>:
    <div className="suppResults">{rows.map(row=>{
       const p=index.get(row.paper)
       if(!p)return null
       const Icon=icons[row.kind]
       const commit=row.kind==='code'?row.url.match(pinned)?.[1]:undefined
       const launch=()=>commit||row.pages?choose(row):void call('link',{url:row.url})
       const action=commit?'阅读代码':row.pages?'打开附件':'查看来源'
       return <article key={row.id} data-supplement={row.id}>
         <header><span><Icon/>{kinds[row.kind]}</span><i/>{short(p,catalog)}
           <div className="space"/>{commit?<code title={commit}>{commit.slice(0,9)}</code>:<small>{row.pages?row.pages+' 页':new URL(row.url).hostname}</small>}
         </header>
         <button className="suppTitle" onClick={launch} title={action}>{row.title}<ArrowUpRight/></button>
         <p>{row.summary}</p>
         <footer>
           <button className="labOption" onClick={launch}>{action}</button>
           {p.hasPdf&&<button className="labOption" onClick={()=>open(p)}><BookOpen/>读论文</button>}
           <div className="space"/>
           <Button label="复制资料链接" onClick={()=>copy(row.link)}><Link2/></Button>
           <Button label="带资料向 Codex 提问" onClick={()=>show({view:'capture',seed:{kind:'question',paper:p.id,title:'核对 '+short(p,catalog)+' 的'+kinds[row.kind],body:row.title+'\n'+row.url+'\n\n'+row.summary+'\n\n我的问题是'}})}><MessagesSquare/></Button>
         </footer>
       </article>
    })}</div>}
   {more&&<button className="secondary" onClick={()=>increase(limit+24)}>更多资料</button>}
   <p className="labHint">补充文件单独计页。打开论文可核对原文页码。代码仅在打开时从对应的公开版本读取。</p>
 </Sheet>
}
