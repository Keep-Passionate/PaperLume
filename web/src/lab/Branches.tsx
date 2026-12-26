import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,GitBranch,GitCompareArrows,GitFork,Loader2,RefreshCw,Unlink,X} from 'lucide-react'
import {notify,start} from '../bridge'
import {Sheet,Finder,useAction} from './Sheet'
import {type Project,lab} from './types'
import './branches.css'

type Branch={name:string;head:string}
type Selected={main:Project;reference?:Project}
export function BranchTabs({main,reference,active,select,configure,disabled}:Selected&{
  active:boolean;select:(other:boolean)=>void;configure:()=>void;disabled:boolean
}){
 const entry=(row:Project,other:boolean)=>
   <button disabled={disabled} aria-pressed={active===other} title={(row.branch||'仓库默认分支')+' · '+(row.prefix||'整个仓库')}
     onClick={()=>select(other)} className="branchEntry">
    <small>{other?<GitFork/>:<GitBranch/>}{other?'对照分支':'项目分支'}<code>{row.head.slice(0,7)}</code></small>
    <b dir="auto">{row.branch||'默认分支'}</b>
   </button>
 return <div className="branchTabs">
   {entry(main,false)}
   {reference?entry(reference,true):<button className="branchEntry newBranch" disabled={disabled} onClick={configure}><GitCompareArrows/>添加对照分支</button>}
 </div>
}
export function BranchChooser({main,reference,leave,done}:Selected&{leave:()=>void;done:(side?:Project)=>void}){
 const [prefix,setPrefix]=useState(reference?.prefix||''),[branch,pick]=useState(reference?.branch||'')
 const [rows,load]=useState<Branch[]>(),[query,type]=useState(''),[limit,more]=useState(56)
 const [forget,confirm]=useState(false),[operation,wait]=useState<'list'|'save'|''>('')
 const {busy,error,run}=useAction()
 const job=useRef<{cancel:()=>Promise<unknown>}>(undefined)
 useEffect(()=>()=>{void job.current?.cancel()},[])
 function browse(){
  void run(async()=>{
   wait('list')
   try{
    const op=start<Branch[]>('projectBranches',{project:main.id})
    job.current=op
    const results=await op.promise
    load(results.filter(r=>r.name!==main.branch))
   }finally{wait('');job.current=undefined}
  })
 }
 function save(){
   void run(async()=>{
     wait('save')
     try{
       const op=start<Project>('projectRepository',{project:main.id,branch:branch.trim(),prefix:prefix.trim(),
         reference:true,basis:main.head,previous:reference?.head||''})
       job.current=op
       const data=await op.promise
       notify('已保留项目分支并打开 '+data.files+' 个对照文件')
       done(data)
     }finally{wait('');job.current=undefined}
   })
 }
 const visible=rows?.filter(b=>b.name.toLowerCase().includes(query.toLowerCase().trim()))
 return <Sheet title="选择对照分支" close={leave} wide actions={<button className="labOption" onClick={leave}><ArrowLeft/>返回文件</button>}
   foot={<>
     {reference&&<button className="quietDanger" disabled={busy} onClick={()=>confirm(true)}><Unlink/>移除对照</button>}
     <div className="space"/>
     {busy?<button className="secondary" onClick={()=>job.current?.cancel()}><X/>停止读取</button>:
       <button className="primary" onClick={save} disabled={!branch.trim()||main.branch===branch.trim()}><GitCompareArrows/>读取并对照</button>}
   </>}>
   <div className="branchChoice">
    <div className="labRepo">
     <strong><GitBranch/>{main.repo}</strong>
     <div className="labInline">项目分支 · {main.branch||'默认分支'} <code>{main.head.slice(0,8)}</code></div>
    </div>
    {forget&&<div className="labMessage">移除本机对照关系后，原项目分支、GitHub 仓库和已摘录的材料仍保留。
      <div className="labInline">
        <button className="secondary" onClick={()=>confirm(false)}>取消</button>
        <button className="quietDanger" disabled={busy} onClick={()=>run(async()=>{
           await lab('forgetReference',{project:main.id,head:reference!.head})
           done()
        })}>确认移除</button>
      </div>
    </div>}
    <p className="labHint">在同一仓库选一个并行研究方向。可随时来回查看两份文件清单，或只看两者的差异。两个分支都保持只读。</p>
    <label className="labField">对照分支名<input spellCheck={false} disabled={busy} value={branch} maxLength={150}
       placeholder="填入分支名，或从下方分支列表选择" data-focus onChange={e=>pick(e.target.value)}/></label>
    <label className="labField">对照分支的优先目录<input spellCheck={false} disabled={busy} value={prefix} maxLength={320}
       placeholder="例如 docs/notes，留空查看整个仓库" onChange={e=>setPrefix(e.target.value)}/></label>
    {error}
    {operation==='save'&&<div className="labHint"><Loader2 className="spin"/>读取文件清单，成功后才会更新本机对照。</div>}
    <div className="labInline"><button disabled={busy} className="secondary" onClick={browse}>
       <RefreshCw className={operation==='list'?'spin':''}/>{rows?'刷新列表':'从 GitHub 列出分支'}
    </button><div className="space"/><small>{visible?visible.length+' 个可选分支':'只读取分支名和提交号'}</small></div>
    {rows&&<>
      <Finder label="筛选对照分支" value={query} onChange={q=>{type(q);more(56)}}/>
      <div className="labRows branchRows">{visible?.slice(0,limit).map(r=>
        <button key={r.name} className="labRow" aria-pressed={branch===r.name} disabled={busy} onClick={()=>pick(r.name)}>
          <GitFork/><span>{r.name}</span><code>{r.head.slice(0,8)}</code>{r.name===branch&&<Check/>}
        </button>)}
      {!!visible&&visible.length>limit&&<button className="labMore" onClick={()=>more(limit+100)}>再显示 100 项</button>}</div>
    </>}
   </div>
 </Sheet>
}
