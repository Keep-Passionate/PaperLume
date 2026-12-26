import {useContext,useEffect,useMemo,useState} from 'react'
import {ArrowRight,BookOpen,Check,ChevronRight,CircleCheck,ExternalLink,Feather,FilePenLine,FileText,FolderPlus,GitBranch,Layers,LibraryBig,Link2,LockKeyhole,Mountain,Orbit,Plus,PlusCircle,ScanLine,Triangle,Unlink,Waves} from 'lucide-react'
import {Reading,short,sourceLink,citation} from '../catalog'
import {call,notify,explain} from '../bridge'
import type {Paper} from '../types'
import {Button,Menu} from '../ui'
import {saveBeforeClose} from '../writing/closing'
import type {DraftInfo} from '../writing/document'
import {useDesk,lab,age,ticket,type Project,type ProjectStyle} from './types'
import {Blank,Busy,Finder,Sheet,useAction} from './Sheet'

export function Projects(){
 const {active,projects,show,activate}=useDesk()
 return <Sheet title="科研项目" foot={<><span className="space"/><button className="primary" onClick={()=>show({view:'project',create:true})}><Plus/>新建科研项目</button></>}>
   <div className="labRows">
    {projects.map(p=><button className="labRow" key={p.id} onClick={async()=>{await activate(p.id);show()}}>
      {p.id===active?.id?<CircleCheck/>:<Orbit/>}
      <span><b>{p.title}</b><small>{p.papers} 篇文献 · {p.drafts} 份稿件 · {p.tasks} 个待办</small></span>
      <ChevronRight/>
    </button>)}
    {!projects.length&&<Blank>为一个研究问题新建项目，论文和稿件都可沿用本机已有内容。</Blank>}
   </div>
 </Sheet>
}
function slugify(name:string){
 return name.toLowerCase().trim().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^[^a-z]+|-+$/g,'').slice(0,48)
}
export function ProjectForm({create=false}:{create?:boolean}){
 const {show,active,refresh,activate,navigate}=useDesk()
 const p=create?undefined:active
 const [title,name]=useState(p?.title||''),[slug,id]=useState(p?.id||''),[auto,automatic]=useState(true)
 const [style,choose]=useState<ProjectStyle>(p?.style||'orbit')
 const [focus,objective]=useState(p?.focus||'')
 const {error,busy,run}=useAction()
 const fallback=useState(()=>'project-'+ticket().slice(0,7))[0]
 function save(){
  void run(async()=>{
   const project=slug.trim()||fallback
   await lab('project',{project,title,focus,style,create:!p,activate:true})
   await refresh()
   await activate(project)
   navigate('home')
   notify(p?'项目已更新':'已创建项目，可加入文献和稿件')
  })
 }
 return <Sheet title={p?'编辑项目':'新建科研项目'} changed={title!==(p?.title||'')||focus!==(p?.focus||'')}
    foot={<><span className="space"/><button className="primary" disabled={busy||!title.trim()} onClick={save}><Check/>{p?'保存项目':'创建并打开'}</button></>}>
   <div className="labForm">
    <label className="labField">项目名称<input data-focus value={title} onChange={e=>{name(e.target.value);if(auto&&!p)id(slugify(e.target.value))}} maxLength={100} placeholder="给这条研究主线取名"/></label>
    <label className="labField">Codex 项目短名<input spellCheck={false} value={slug} onChange={e=>{id(e.target.value);automatic(false)}} disabled={!!p} maxLength={48} placeholder={fallback}/>
      <small>短名用于联动，创建后保持不变。支持小写字母、数字、短横线和下划线。</small></label>
    <label className="labField">研究问题<textarea value={focus} maxLength={800} rows={4} placeholder="你想用什么证据，回答哪个问题？" onChange={e=>objective(e.target.value)}/></label>
    <div className="labField">项目封面
     <div className="labStyle">{([['orbit','星轨',Orbit],['ridge','山海',Mountain],['prism','棱镜',Triangle],['tide','潮汐',Waves]] as const).map(([k,v,I])=>
       <button key={k} type="button" aria-pressed={k===style} onClick={()=>choose(k)}><I/>{v}</button>)}</div>
    </div>
   </div>{error}
 </Sheet>
}

export function Membership({papers}:{papers:Paper[]}){
 const {show,projects,refresh}=useDesk()
 const [membership,display]=useState<string[][]>()
 const {run,error,busy}=useAction()
 const ids=papers.map(p=>p.id)
 const load=async()=>{
    const overview=await Promise.all(projects.map(p=>lab<{papers:string[]}>('overview',{project:p.id,limit:1})))
    display(overview.map(x=>x.papers))
 }
 useEffect(()=>{void run(load)},[])
 return <Sheet title="所属科研项目" foot={<button className="primary" onClick={()=>show()}>完成</button>}>
   <p className="labHint">{papers.length===1?papers[0].title:'已选择 '+papers.length+' 篇论文'}。可以同时加入多条主线，同一篇全文只占一份空间。</p>
   <div className="labRows">
    {!membership&&!error?<Busy/>:projects.map((p,i)=>{
      const current=new Set(membership?.[i]),count=ids.filter(x=>current.has(x)).length
      const all=count===ids.length
      return <button className="labRow" key={p.id} disabled={busy} onClick={()=>run(async()=>{
        await lab('shelf',{project:p.id,papers:ids,unlink:all})
        await Promise.all([load(),refresh()]);notify(all?'已移出该项目，保留原论文':'已加入 '+p.title)
      })}>
       {all?<CircleCheck/>:<PlusCircle/>}
       <span><b>{p.title}</b><small>已选论文中 {count} / {ids.length} 篇属于这个项目</small></span><small>{all?'移出':'加入'}</small>
      </button>
    })}
   </div>
   {!projects.length&&<button className="secondary" onClick={()=>show({view:'project',create:true})}><Plus/>新建第一个项目</button>}
   {error}
 </Sheet>
}

export function Papers({papers}:{papers:Paper[]}){
 const {active,projectPapers,refresh,open,overview,show,navigate}=useDesk()
 const {catalog}=useContext(Reading)
 const [browse,all]=useState(active!.papers===0)
 const [q,query]=useState(''),[limit,more]=useState(48)
 const {run,error,busy}=useAction()
 const term=q.trim().toLocaleLowerCase()
 const pool=useMemo(()=>new Set(overview?.papers),[overview])
 const filtered=useMemo(()=>(browse?papers:projectPapers).filter(p=>!p.deletedAt&&(!term||
    [p.title,p.authors,p.doi,p.arxiv,p.venue,p.abstract,...p.tags,...p.collections].join(' ').toLowerCase().includes(term))),[browse,projectPapers,papers,term])
 function toggle(id:string,unlink:boolean){
   void run(async()=>{
     await lab('shelf',{project:active!.id,papers:[id],unlink})
     await refresh()
     notify(unlink?'已移出项目，书库原文保留':'已加入项目')
   })
 }
 return <Sheet title="项目文献" wide actions={<button className="secondary" onClick={()=>navigate('all')}><LibraryBig/>完整书库</button>}
   foot={<><small>移出项目只改变归属，不删除论文。</small><span className="space"/>
     <button className="primary" onClick={()=>all(!browse)}>{browse?<><Check/>回到项目</>:<><Plus/>从书库添加</>}</button></>}>
   <Finder value={q} label={browse?'搜索整个书库':'搜索项目论文和导读'} onChange={s=>{query(s);more(48)}}/>
   <div className="labInline"><b>{browse?'本机书库':'本项目'} · {filtered.length}</b><span className="space"/><small>{active!.papers} 篇已关联</small></div>
   {error}
   <div className="labRows labPapers">
    {filtered.slice(0,limit).map(p=>{
     const member=pool.has(p.id),link=sourceLink(p,catalog)
     return <div key={p.id} className="labPaperRow">
      <div className="labInline"><strong>{short(p,catalog)}</strong><span className="space"/>
       <small>{citation(p)}</small><Button label={member?'移出项目':'加入项目'} active={member} disabled={busy} onClick={()=>toggle(p.id,member)}>{member?<Check/>:<Plus/>}</Button></div>
      {catalog[p.id]?.code&&<small>{p.title}</small>}
      <p>{catalog[p.id]?.summary||p.abstract}</p>
      <div className="labInline labJumps">
       {p.hasPdf?<button className="labOption" onClick={()=>open(p)}><BookOpen/>{p.openedAt?'继续阅读':'阅读'}</button>:<small>待补全文</small>}
       {catalog[p.id]?.jumps?.slice(0,6).map((j,i)=><button type="button" key={i} title={j.comment} onClick={()=>open(p,j.page)}>第 {j.page} 页</button>)}
       <span className="space"/>{link&&<Button label="核对原文" onClick={()=>call('link',{url:link})}><ExternalLink/></Button>}
      </div>
     </div>
    })}
    {!filtered.length&&<Blank>没有匹配的文献</Blank>}
    {filtered.length>limit&&<button className="labMore" onClick={()=>more(limit+50)}>再显示 50 篇</button>}
   </div>
 </Sheet>
}

export function Drafts(){
 const {active,overview,show,refresh,write}=useDesk()
 const [items,list]=useState<DraftInfo[]>(),[mode,toggle]=useState(false)
 const [query,find]=useState('')
 const {run,error,busy}=useAction()
 useEffect(()=>{void run(async()=>{
    await saveBeforeClose()
    const values=await call<DraftInfo[]>('drafts')
    list(values.filter(r=>!r.archived))
 })},[])
 const attached=new Map(overview?.drafts.map(d=>[d.id,d]))
 const rows=(mode?items||[]:overview?.drafts||[]).filter(r=>!query.trim()||r.title.toLowerCase().includes(query.toLowerCase()))
 return <Sheet title="项目稿件" back={undefined} actions={<Button label="创建项目稿件" onClick={()=>show({view:'newDraft'})}><Plus/></Button>}
    foot={<><button className="secondary" onClick={()=>toggle(!mode)}>{mode?'仅看项目稿件':'关联已有稿件'}</button>
     <div className="space"/><button className="primary" onClick={()=>show({view:'newDraft'})}><Plus/>新建稿件</button></>}>
   <Finder label={mode?'查找本机的稿件':'查找项目稿件'} value={query} onChange={find}/>
   <p className="labHint"><LockKeyhole/>{mode?'关联后 Codex 可以在这个项目读取稿件正文、发送修改建议。你自己写的稿件需要本地确认才能采纳修改。':'协作稿允许 Codex 在已知版本上续写。手工稿使用需要你确认的修改建议。解除关联会保留稿件正文和版本。'}</p>
   {error}
   <div className="labRows">
    {!items&&!error?<Busy/>:!rows.length?<Blank>这里还没有稿件，可新建或关联已有稿件。</Blank>:rows.map(d=>{
     const linked=attached.has(d.id)
     return <div key={d.id} className="labRow">
       <button className="labRowInner" onClick={()=>write(d.id)}>
        <FileText/><span><b>{d.title||'未命名稿件'}</b><small>{linked?(attached.get(d.id)?.managed?'协作稿':'手工稿')+' · ':''}第 {d.revision} 版 · {age(d.updated)}</small></span>
       </button>
       {linked&&<Button label="在 LaTeX 预览中打开" onClick={()=>write(d.id,undefined,true)}><ScanLine/></Button>}
       <Button label={linked?'解除稿件关联':'关联至本项目'} disabled={busy} onClick={()=>run(async()=>{
          await lab('assign',{project:active!.id,draft:d.id,unlink:linked})
          await refresh();notify(linked?'已解除关联，手稿仍在写作台':'已加入项目')
       })}>{linked?<Unlink/>:<Link2/>}</Button>
     </div>
    })}
   </div>
 </Sheet>
}
export function NewDraft(){
 const {show,active,write,refresh}=useDesk()
 const [title,name]=useState(''),[heading,chapter]=useState('引言'),[question,set]=useState(active?.focus||'')
 const {busy,run,error}=useAction()
 return <Sheet title="新建项目稿件" back={{view:'drafts'}} changed={!!title}
  foot={<button className="primary" disabled={busy||!title.trim()||!heading.trim()} onClick={()=>run(async()=>{
    await saveBeforeClose()
    const item=await lab<{draft:string}>('write',{project:active!.id,title,mode:'create',heading,question,
      sectionKind:heading==='引言'?'intro':heading==='摘要'?'abstract':'other'})
    await refresh();write(item.draft)
  })}><Feather/>开始写作</button>}>
  <div className="labForm">
    <label className="labField">稿件名称<input maxLength={220} data-focus placeholder="给工作稿起一个名字" value={title} onChange={e=>name(e.target.value)}/></label>
    <label className="labField">研究问题<textarea rows={4} value={question} onChange={e=>set(e.target.value)}/></label>
    <label className="labField">从哪一节开始？<input maxLength={120} value={heading} onChange={e=>chapter(e.target.value)}/></label>
    <p className="labHint"><LockKeyhole/>这是一份手工稿。Codex 可读取项目正文、发回带原文的建议，采纳时自动保留快照。</p>
    {error}
  </div>
 </Sheet>
}
