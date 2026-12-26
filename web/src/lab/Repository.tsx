import {BranchChooser,BranchTabs} from './Branches'
import {useDeferredValue,useEffect,useMemo,useRef,useState} from 'react'
import {AlertTriangle,ArrowRight,Check,ChevronRight,CloudOff,ExternalLink,FileCode2,FileText,FolderGit2,GitBranch,GitCommitHorizontal,Github,Link2,Loader2,LockKeyhole,RefreshCw,Settings2,Unlink,X} from 'lucide-react'
import {Button} from '../ui'
import {call,explain,notify,start} from '../bridge'
import {ExtractDialog,type Preview,type Tree} from '../writing/Sources'
import type {Material} from '../writing/document'
import '../writing/writing.css'
import {Sheet,Finder,Busy,Blank,useAction} from './Sheet'
import {SnapshotDiff,type SnapshotPair,type Changes} from './SnapshotDiff'
import {useDesk,lab,age,ticket,type Project} from './types'

export function RepositoryConnect(){
 const {active:p,refresh,show}=useDesk()
 const [repo,name]=useState(p?.repo||''),[branch,setBranch]=useState(p?.branch||''),[prefix,scope]=useState(p?.prefix||'')
 const [confirm,ask]=useState(false)
 const {busy,run,error}=useAction()
 const job=useRef<ReturnType<typeof start<Project>>>(undefined)
 useEffect(()=>()=>{void job.current?.cancel()},[])
 function save(){
   void run(async()=>{
    const op=start<Project>('projectRepository',{project:p!.id,repo:repo.trim(),branch:branch.trim(),prefix:prefix.trim()})
    job.current=op
    try{
      const data=await op.promise
      await refresh()
      notify('已读取 '+data.files+' 个文件名，提交 '+data.head.slice(0,8))
      show({view:'git'})
    }finally{job.current=undefined}
   })
 }
 return <Sheet title="连接 GitHub" back={p?.head?{view:'git'}:undefined}
   foot={<>{p?.head&&<button className="quietDanger" onClick={()=>ask(true)} disabled={busy}><Unlink/>解除关联</button>}
    <span className="space"/>
    {busy?<button className="secondary" onClick={()=>job.current?.cancel()}><Loader2 className="spin"/>停止读取</button>
      :<button className="primary" disabled={!repo.trim()} onClick={save}><Github/>读取并连接</button>}</>}>
   {confirm&&<div className="labMessage">解除后将保留本机缓存和已选摘录。<div className="labInline">
    <button className="secondary" onClick={()=>ask(false)}>取消</button>
    <button className="quietDanger" onClick={()=>run(async()=>{
      await lab('disconnect',{project:p!.id});await refresh();show()
    })}>确认解除</button></div></div>}
   <p className="labHint"><LockKeyhole/>研光通过电脑已有的 Git 凭据读取私库。只取文件目录和你点开的内容，已选行可以留在本机。</p>
   <label className="labField">GitHub 仓库<input value={repo} placeholder="owner/repository" data-focus spellCheck={false} autoComplete="off" onChange={e=>name(e.target.value)}/></label>
   <label className="labField">分支<input value={branch} placeholder="留空使用默认分支" spellCheck={false} onChange={e=>setBranch(e.target.value)}/></label>
   <label className="labField">优先目录<input value={prefix} placeholder="例如 docs/research，留空查看整个仓库" spellCheck={false} onChange={e=>scope(e.target.value)}/></label>
   <p className="labHint">如需授权，请用 Git Credential Manager 登录 GitHub。这里无需填写令牌或 API Key。</p>
   {error}
 </Sheet>
}
const cache=new Map<string,Tree>()
const treeKey=(p:Project)=>[p.id,p.repo,p.branch,p.head].join(' ')
export function RepoBrowser(){
 const {active,revision}=useDesk()
 const main=active!
 const [ref,update]=useState<Project>(),[other,select]=useState(false),[chooser,choose]=useState(false)
 useEffect(()=>{
   let present=true
   lab<{project:Project|null}>('reference',{project:main.id}).then(r=>{
     if(!present)return
     update(r.project||undefined)
     if(!r.project)select(false)
   }).catch(e=>{if(present)notify(explain(e))})
   return ()=>{present=false}
 },[main.id,main.head,revision])
 const apply=(side?:Project)=>{update(side);select(!!side);choose(false)}
 if(chooser)return <BranchChooser main={main} reference={ref} done={apply} leave={()=>choose(false)}/>
 const selected=other&&ref?ref:main
 return <ProjectFiles key={treeKey(main)} main={main} p={selected} reference={ref} select={select}
    configure={()=>choose(true)} applied={apply}/>
}
function ProjectFiles({main,p,reference,select,configure,applied}:{main:Project;p:Project;reference?:Project;
 select:(v:boolean)=>void;configure:()=>void;applied:(p:Project)=>void}){
 const {refresh,show}=useDesk()
 const side=p===reference
 const source={project:main.id,reference:side,basis:main.head}
 const [index,view]=useState<Tree|undefined>(()=>cache.get(treeKey(p)))
 const tree=index?.commit===p.head&&index.repo===p.repo&&index.branch===p.branch?index:cache.get(treeKey(p))
 const [scope,narrow]=useState(!!p.prefix),[q,query]=useState(''),[limit,more]=useState(18)
 const [file,open]=useState<{data:Preview;line:number}>(),[loading,wait]=useState('')
 const [changes,track]=useState<Changes>(),[pair,compare]=useState<SnapshotPair>()
 const filtered=changes&&changes.head===p.head&&changes.previous===p.previousHead?changes:undefined
 const inScope=useMemo(()=>filtered?.entries.filter(x=>x.path.startsWith(p.prefix)).length||0,[filtered,p.prefix])
 const delta=useMemo(()=>new Map(filtered?.entries.map(x=>[x.path,x.status])),[filtered])
 const {busy,run,error,report}=useAction()
 const job=useRef<{cancel:()=>Promise<unknown>}>(undefined)
 const key=useDeferredValue(q.trim().toLowerCase())
 const rows=useMemo(()=>(filtered?[...delta.keys()]:tree?.paths||[]).filter(path=>
    (!scope||path.startsWith(p.prefix))&&(!key||path.toLowerCase().includes(key))),[tree,p.prefix,scope,key,delta,filtered])
 useEffect(()=>{
   more(18)
   if(rows.length<=18)return
   const timer=window.setTimeout(()=>more(prev=>Math.max(prev,72)),220)
   return ()=>window.clearTimeout(timer)
 },[rows])
 function tab(next:boolean){
   if(next===side||busy)return
   const to=next?reference:main
   if(!to)return
   track(undefined);query('');report('');more(18)
   narrow(!!to.prefix);view(cache.get(treeKey(to)));select(next)
 }
 function browse(update=false){
   void run(async()=>{
    try{
      if(update){
        track(undefined)
        wait('sync')
        const s=start<Project>('projectRepository',{...source,repo:p.repo,branch:p.branch,prefix:p.prefix,previous:reference?.head||''})
        job.current=s
        const after=await s.promise
        if(side)applied(after)
        else await refresh()
        notify(after.head===p.head?'已是该分支最新提交':'已读取提交 '+after.head.slice(0,8))
        if(!side&&after.head!==p.head)return
      }
      wait('tree')
      const t=start<{project:Project;tree:Tree}>('projectTree',source)
      job.current=t
      const res=await t.promise
      if(cache.size>=4)cache.delete(cache.keys().next().value!)
      cache.set(treeKey(res.project),res.tree)
      view(res.tree)
    }finally{wait('');job.current=undefined}
   })
 }
 useEffect(()=>{
   if(!tree)browse()
 },[side,p.branch,p.head])
 useEffect(()=>()=>{void job.current?.cancel()},[])
 function difference(){
   if(filtered){track(undefined);return}
   void run(async()=>{
     try{
       wait('diff')
       const op=start<Changes>('projectChanges',{...source,head:p.head})
       job.current=op
       track(await op.promise)
     }finally{wait('');job.current=undefined}
   })
 }
 function preview(path:string){
  if(!tree)return
  void run(async()=>{
   wait(path)
   const kind=delta.get(path)
   const read=(commit:string)=>{
      const op=start<Preview>('projectFile',{...source,head:tree.commit,commit,path})
      job.current=op
      return op.promise
   }
   try{
     if(kind==='modified'&&filtered){
       const after=await read(tree.commit)
       const before=await read(filtered.previous)
       compare({before,after})
     }else{
       const data=await read(kind==='removed'&&filtered?filtered.previous:tree.commit)
       open({data,line:1})
     }
   }finally{wait('');job.current=undefined}
  })
 }
 function save(m:Material){
  void run(async()=>{
    const rec=await lab<{id:string}>('material',{project:p.id,kind:'evidence',ticket:ticket(),localOnly:true,
      title:((m.name.split('/').at(-1)||'仓库证据')+' · '+m.range).slice(0,196),body:m.text,link:m.link||''})
    await refresh()
    notify('已保存仅本机可见的 GitHub 摘录')
    show({view:'record',id:rec.id})
  })
 }
 const link='https://github.com/'+p.repo+'/tree/'+(tree?.commit||p.head)+(scope&&p.prefix?'/'+p.prefix.split('/').map(encodeURIComponent).join('/'):'')
 return <Sheet title="GitHub 资料" wide actions={<>
  <Button label="管理对照分支" disabled={busy} onClick={configure}><GitBranch/></Button>
  <Button label="连接设置" disabled={busy} onClick={()=>show({view:'connect'})}><Settings2/></Button>
  <Button disabled={busy} label="从 GitHub 更新提交" onClick={()=>browse(true)}><RefreshCw className={loading==='sync'?'spin':''}/></Button>
 </>} foot={<>
    <LockKeyhole/><small>仅本机读取 · 摘录可回到原始提交</small><div className="space"/>
    {busy&&job.current?<button className="secondary" onClick={()=>job.current?.cancel()}><X/>停止</button>:
     <button className="secondary" onClick={()=>call('link',{url:link})}><ExternalLink/>访问 GitHub</button>}
 </>}>
   <div className="labRepo branchInfo">
    <strong><Github/>{p.repo}<small>{age(p.synced)}同步</small></strong>
    <BranchTabs main={main} reference={reference} active={side} select={tab} configure={configure} disabled={busy}/>
    {side&&<p>{p.previousHead?'可对比项目分支与当前对照分支的可读文件。':'两个分支目前指向同一个提交。'}</p>}
   </div>
   <Finder value={q} onChange={query} label="按文件名或路径搜索"/>
   <div className="labInline labPath">
    {p.prefix&&<button aria-pressed={scope} className="labOption" title="在优先目录和整个仓库之间切换" onClick={()=>narrow(!scope)}><FolderGit2/>{scope?p.prefix:'整个仓库'}<ChevronRight/></button>}
    <div className="space"/>
    {p.previousHead&&<button className="snapPick" disabled={busy} onClick={difference} aria-pressed={!!filtered}
       title="仅在本地对比两次文件清单，点开已修改文件时才读取两版内容">
       {loading==='diff'?<Loader2 className="spin"/>:<GitCommitHorizontal/>}{side?'对比分支':'只看变化'}</button>}
    <small>{rows.length.toLocaleString()} 个文件</small>
   </div>
   {error}
   {filtered&&<div className="labInline snapRevision">{filtered.previous.slice(0,8)}<ArrowRight/>{filtered.head.slice(0,8)}<small>{side?'项目 → 对照':'上次 → 当前'} · 点开修改项时读取两个版本</small></div>}
   {filtered&&p.prefix&&<div className="scopeChange">
     {filtered.truncated?'已核实的差异中，':''}整个仓库有 <b>{filtered.entries.length}</b> 项可读文件差异，优先目录有 <b>{inScope}</b> 项。
     {scope&&filtered.entries.length>inScope&&<button onClick={()=>{query('');narrow(false)}}>看整个仓库</button>}
   </div>}
   {filtered?.truncated&&<p className="labHint">一侧清单不完整，只显示可以证实的增删和修改。</p>}
   {!filtered&&tree?.truncated&&<p className="labHint">目录较大，这里只列出部分可读文件。</p>}
   {loading==='sync'&&<p className="labHint"><Loader2 className="spin"/>正在从远端更新目录。现有提交会保留到更新成功。</p>}
   {!tree&&busy?<Busy/>:!rows.length?<Blank>{filtered&&!key?(scope?'优先目录内没有可确认的差异。':'两份清单之间没有可确认的差异。'):'没有匹配的文本文件'}</Blank>:<div className="labRows gitRows">
    {rows.slice(0,limit).map(path=>{
      const text=scope?path.slice(p.prefix.length):path
      const k=text.lastIndexOf('/')
      const state=delta.get(path)
      return <button className="labRow" key={path} onClick={()=>preview(path)} title={path} disabled={busy&&path!==loading}>
       {/\.(md|tex|rst|bib)$/i.test(path)?<FileText/>:<FileCode2/>}
       <span><b>{text.slice(k+1)}</b>{k>=0&&<small>{text.slice(0,k)}</small>}</span>
       {state&&<strong className={'changeFlag '+state}>{{modified:'修改',added:'新增',removed:'移除'}[state]}</strong>}
       {loading===path?<Loader2 className="spin"/>:<ChevronRight/>}
      </button>
    })}
    {limit<rows.length&&<button className="labMore" onClick={()=>more(limit+100)}>再显示 100 项</button>}
   </div>}
   {pair&&!file&&<SnapshotDiff pair={pair} branches={side} close={()=>compare(undefined)} pick={(data,line)=>open({data,line})}/>}
   {file&&tree&&<ExtractDialog workspace tree={{...tree,commit:file.data.commit}} file={file.data} initial={file.line} close={()=>open(undefined)} add={save}
     ask={m=>show({view:'capture',seed:{kind:'question',localOnly:true,link:m.link,quote:m.text,
       title:('核对 '+file.data.path+' · '+m.range).slice(0,196),
       body:'请结合这几行代码，说明输入、处理和输出。把可以直接证实的结论和仍需验证的假设分开，标明对应行号。'}})}/>}
 </Sheet>
}
