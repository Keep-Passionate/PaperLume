import {useDeferredValue,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,ChevronRight,FileCode2,FileText,GitCommitHorizontal,Loader2,RotateCcw,X} from 'lucide-react'
import {call,notify,start} from '../bridge'
import type {Paper} from '../types'
import {ExtractDialog,type Preview,type Tree} from '../writing/Sources'
import type {Material} from '../writing/document'
import '../writing/writing.css'
import {Sheet,Finder,Busy,Blank,useAction} from './Sheet'
import {lab,ticket,useDesk} from './types'
import type {Resource} from './ResourcePanel'

type Catalog=Omit<Tree,'local'|'branch'>&{cached:boolean}
const base=(path:string)=>path.split('/').at(-1)!
export default function ResourceCode({paper,row,back}:{paper:Paper;row:Resource;back:()=>void}){
 const {active,show,refresh,projectPapers}=useDesk()
 const linked=projectPapers.some(r=>r.id===paper.id)
 const [tree,setTree]=useState<Catalog>(),[file,open]=useState<Preview>()
 const [q,query]=useState(''),[limit,more]=useState(60),[reading,wait]=useState('')
 const {busy,error,run}=useAction()
 const job=useRef<{cancel:()=>Promise<unknown>}>(undefined)
 const key=useDeferredValue(q.toLowerCase().trim())
 const paths=useMemo(()=>tree?.paths.filter(t=>!key||t.toLowerCase().includes(key))||[],[tree,key])
 const cues=useMemo(()=>{
   if(!tree)return [row.summary]
   const names=new Map<string,string>()
   for(const path of tree.paths){
     const name=base(path)
     names.set(name,names.has(name)?'':path)
   }
   const targets=new Set(tree.paths)
   return row.summary.split(/([a-zA-Z0-9_-][a-zA-Z0-9_/.-]{0,418}\.[a-zA-Z0-9]{1,8})/g).map((token,i)=>{
     const path=targets.has(token)?token:names.get(token)
     return i%2&&path?{path,token}:token
   })
 },[tree,row.summary])
 const source={paper:paper.id,id:row.id}
 function fetchCode(path?:string){
   void run(async()=>{
     wait(path||'/')
     try{
       if(path){
         const op=start<Preview>('resourceFile',{...source,path})
         job.current=op
         open(await op.promise)
       }else{
         const op=start<Catalog>('resourceTree',source)
         job.current=op
         setTree(await op.promise)
       }
     }finally{wait('');job.current=undefined}
   })
 }
 useEffect(()=>{fetchCode();return ()=>{void job.current?.cancel()}},[])
 function save(m:Material){
   if(!active)return
   void run(async()=>{
    const s=await lab<{id:string}>('material',{project:active.id,kind:'evidence',ticket:ticket(),localOnly:true,
      paper:linked?paper.id:'',title:(base(m.name)+' · '+m.range).slice(0,196),body:m.text,link:m.link||''})
    await refresh()
    notify('摘录与提交行号已保存在本机')
    show({view:'record',id:s.id})
   })
 }
 function ask(m:Material){
   show({view:'capture',seed:{kind:'question',paper:paper.id,link:m.link,quote:m.text,
     title:('对照论文与 '+base(m.name)+' · '+m.range).slice(0,196),
     body:'请对照论文和所选代码，逐项说明输入、决策和评测口径。给出原文页码与对应行号，列出这段实现无法单独证明的结论。'}})
 }
 return <Sheet title="阅读代码" close={back} wide actions={<>
   <button className="labOption" onClick={back}><ArrowLeft/>补充资料</button>
   <button className="labOption" onClick={()=>call('link',{url:row.url})}>GitHub<ArrowUpRight/></button>
 </>} foot={<>
    <span className="labHint">匿名只读 · 单个文件最多 512 KiB · 已读文本可离线查看</span>
    <div className="space"/>
    {reading&&<button className="secondary" onClick={()=>void job.current?.cancel()}><X/>取消读取</button>}
 </>}>
  <section className="sourceSummary">
   <h3>{row.title}</h3><p>{cues.map((cue,i)=>typeof cue==='string'?cue:
     <button className="sourceCue" disabled={busy} key={i} title={cue.path} onClick={()=>fetchCode(cue.path)}>
       {cue.token}{reading===cue.path&&<Loader2 className="spin"/>}
     </button>)}</p>
   {tree&&<div><span>{tree.repo}</span><GitCommitHorizontal/><code title={tree.commit}>{tree.commit.slice(0,10)}</code>
    <small>{tree.cached?'本机清单':'GitHub 清单'} · {paths.length} 个文件</small></div>}
  </section>
  {error}
  {!tree&&!busy&&<button className="secondary" onClick={()=>fetchCode()}><RotateCcw/>重试读取</button>}
  {tree?.truncated&&<p className="labHint">目录较大，已显示部分可读文件。</p>}
  {!linked&&active&&<p className="labHint">论文尚未关联此项目。本地摘录将单独保存，保留文件链接和行号。</p>}
  {!tree?busy?<Busy/>:null:<>
    <Finder value={q} onChange={v=>{query(v);more(60)}} label="查找源码或说明文件"/>
    {!paths.length?<Blank>没有匹配的小型文本文件</Blank>:<div className="labRows gitRows resourceFiles">
      {paths.slice(0,limit).map(path=><button className="labRow" key={path} title={path} disabled={busy} onClick={()=>fetchCode(path)}>
        {/\.(md|tex|rst|bib)$/i.test(path)?<FileText/>:<FileCode2/>}
        <span><b>{base(path)}</b>{path.includes('/')&&<small>{path.slice(0,path.lastIndexOf('/'))}</small>}</span>
        {reading===path?<Loader2 className="spin"/>:<ChevronRight/>}
      </button>)}
      {limit<paths.length&&<button className="labMore" onClick={()=>more(limit+100)}>再显示 100 项</button>}
    </div>}
  </>}
  {file&&tree&&<ExtractDialog workspace tree={{...tree,branch:'',local:false}} file={file} add={save} ask={ask}
    close={()=>open(undefined)} viewOnly={!active}/>}
 </Sheet>
}
