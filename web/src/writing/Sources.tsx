import {useDeferredValue,useEffect,useRef,useState} from 'react'
import {ArrowLeft,Check,ChevronLeft,ChevronRight,ExternalLink,FileCode2,FileText,FolderGit2,GitBranch,GitCommitHorizontal,Github,Loader2,LockKeyhole,Minus,Plus,Search,ShieldCheck,Square,Trash2,X} from 'lucide-react'
import {call,explain,notify,start} from '../bridge'
import {Button,Modal} from '../ui'
import {lab,useDesk} from '../lab/types'
import {gist,newId,type Material} from './document'

export type Tree={repo:string;branch:string;commit:string;paths:string[];local:boolean;truncated:boolean}
export type Preview={path:string;commit:string;text:string;truncated:boolean;redacted:number}
type Preference={repo:string;branch:string;local:boolean}
type Pick=(source:Material)=>void
export function sourceUrl(tree:Tree,path:string,from:number,to:number){
 if(!tree.repo||tree.local)return undefined
 return 'https://github.com/'+tree.repo+'/blob/'+tree.commit+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+from+(to===from?'':'-L'+to)
}
export function ExtractDialog({tree,file,add,ask,close,workspace=false,initial=1,viewOnly=false}:{tree:Tree;file:Preview;add:Pick;ask?:Pick;close:()=>void;workspace?:boolean;initial?:number;viewOnly?:boolean}){
 const lines=file.text.split('\n'),[from,setFrom]=useState(initial),[to,setTo]=useState(initial),[needle,search]=useState('')
 const total=lines.length,chunk=160
 const [offset,page]=useState(()=>Math.floor((initial-1)/chunk)*chunk)
 const highlight=from>0&&to>=from&&to<=total
 const selection=highlight?lines.slice(from-1,to).join('\n'):''
 const invalid=!selection.trim()||selection.length>3200||/\[已隐藏可能含凭据的行\]|\[此行过长，已省略\]/.test(selection)
 const link=sourceUrl(tree,file.path,from,to)
 const go=(i:number)=>{page(Math.floor((i-1)/chunk)*chunk);requestAnimationFrame(()=>document.getElementById('gitln'+i)?.scrollIntoView({block:'center'}))}
 useEffect(()=>{
   if(initial<=1)return
   const frame=requestAnimationFrame(()=>document.getElementById('gitln'+initial)?.scrollIntoView({block:'center'}))
   return ()=>cancelAnimationFrame(frame)
 },[initial])
 function searchNext(){
  if(!needle.trim())return
  const includes=(v:string)=>v.toLocaleLowerCase().includes(needle.trim().toLocaleLowerCase())
  let i=lines.findIndex((line,k)=>k>=Math.max(0,to)&&includes(line))
  if(i<0)i=lines.findIndex(includes)
  if(i<0){notify('当前预览中没有找到');return}
  setFrom(i+1);setTo(i+1);go(i+1)
 }
 function select(i:number,shift:boolean){
   if(shift){setFrom(Math.min(i,from));setTo(Math.max(i,from))}
   else {setFrom(i);setTo(i)}
 }
 function pin(next:Pick){
   if(invalid)return
   next({id:newId(),kind:'git',name:((tree.repo||'本地提交')+' / '+file.path),range:'L'+from+'–'+to,commit:tree.commit,link,text:selection})
   close()
 }
 return <Modal title="选取提交中的证据" wide close={close}>
  <div className="wsForm gitViewer">
   <div className="wsBetween"><strong className="wsPath">{file.path}</strong><span className="wsCommit"><GitCommitHorizontal/>{tree.commit.slice(0,8)}</span></div>
   <div className="wsSearch"><Search/><input aria-label="在文件中查找" value={needle} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')searchNext()}} placeholder="查找文件内容，Enter 跳到下一处"/><button onClick={searchNext}>查找</button></div>
   <div className="wsBetween wsFine"><span>点击首行，按住 Shift 点击末行</span><div className="wsInline">
     <Button label="上段" disabled={!offset} onClick={()=>go(offset-chunk+1)}><ChevronLeft/></Button>{offset+1}–{Math.min(total,offset+chunk)} / {total}
     <Button label="下段" disabled={offset+chunk>=total} onClick={()=>go(offset+chunk+1)}><ChevronRight/></Button>
   </div></div>
   <div className="gitLines">{lines.slice(offset,offset+chunk).map((l,n)=>{
     const i=offset+n+1
     return <button key={i} id={'gitln'+i} className={i>=from&&i<=to?'picked':''} onClick={e=>select(i,e.shiftKey)}><i>{i}</i><code>{l||' '}</code></button>
   })}</div>
   {(file.redacted>0||file.truncated)&&<p className="wsNote">已隐藏 {file.redacted} 行疑似凭据。{file.truncated?'文件较长，部分内容已省略。':''}</p>}
   <div className="wsBetween"><div className="wsInline gitRange">行号
     <input aria-label="起始行" type="number" min={1} max={total} value={from||''} onChange={e=>setFrom(Math.floor(+e.target.value))}/>至
     <input aria-label="结束行" type="number" min={1} max={total} value={to||''} onChange={e=>setTo(Math.floor(+e.target.value))}/>
     <span className={selection.length>3200?'wsWarn':'wsFine'}>{selection.length} / 3200</span></div>
     {link&&highlight&&<button className="wsLink" onClick={()=>call('link',{url:link})}><ExternalLink/>核对原文</button>}
   </div>
   <p className="wsNote">{viewOnly?'选择一个项目后即可存放摘录。':workspace?'本地摘录仅研光可见。提问会先打开编辑窗口，由你决定是否分享选段。':'摘录会存入这篇稿件。每次发送给模型之前，仍需单独勾选。'}</p>
   {!viewOnly&&<div className="wsInline gitActions">
     {ask&&<button className="secondary" disabled={invalid} onClick={()=>pin(ask)}>带选段提问</button>}
     <button className="primary wsFull" disabled={invalid} onClick={()=>pin(add)}><Plus/>添加本地摘录</button>
   </div>}
  </div>
 </Modal>
}

export function SourcePanel({items,add,remove,locate}:{items:Material[];add:Pick;remove:(id:string)=>void;locate:(p:Material)=>void}){
 const desk=useDesk()
 async function origin(id:string){
   try{
     const project=await lab<string>('locate',{type:'record',id})
     if(!project){notify('未找到对应的项目记录。');return}
     await desk.activate(project)
     desk.show({view:'record',id})
   }catch(e){notify(explain(e))}
 }
 const [repo,change]=useState(''),[branch,setBranch]=useState(''),[saved,remember]=useState(false)
 const [tree,connect]=useState<Tree>(),[file,view]=useState<Preview>(),[page,show]=useState<'files'|'saved'>('saved')
 const [input,set]=useState(''),[count,limit]=useState(65),[busy,working]=useState(''),[error,fail]=useState('')
 const [manual,note]=useState(false),[text,fill]=useState(''),[name,title]=useState('')
 const job=useRef<ReturnType<typeof start>|undefined>(undefined)
 const query=useDeferredValue(input).toLowerCase().trim()
 const paths=query?tree?.paths.filter(p=>p.toLocaleLowerCase().includes(query)):tree?.paths
 useEffect(()=>{
   let live=true
   void call<Preference>('sourcePreference').then(v=>{if(live){change(old=>old||v.repo||'');setBranch(old=>old||v.branch||'');remember(v.local)}})
   return ()=>{live=false;void job.current?.cancel()}
 },[])
 async function load(mode:string,path?:string){
   if(job.current)return
   working(path?'正在读取指定文件…':mode==='remote'?'正在索引远端提交…':'正在读取本地提交…');fail('')
   const req=start<Tree|Preview|null>(path?'sourceFile':'sourceTree',path?{commit:tree?.commit,path}:{mode,repo:repo.trim(),branch:branch.trim()})
   job.current=req
   try{
     const value=await req.promise
     if(!value)return
     if('commit' in value&&'text' in value)view(value)
     else {connect(value);show('files');remember(value.local);set('');limit(65)}
   }catch(e){fail(explain(e))}finally{working('');job.current=undefined}
 }
 const pin:Pick=item=>{add(item);show('saved')}
 return <div className="sourcePanel">
    <div className="wsPaneHeader"><div><h3>研究证据</h3><span>只读 Git 提交与本地摘录</span></div><Button label="手动添加材料" onClick={()=>note(true)}><Plus/></Button></div>
    <div className="wsChips"><button className={page==='saved'?'active':''} onClick={()=>show('saved')}>我的摘录 · {items.length}</button>
      <button className={page==='files'?'active':''} onClick={()=>show('files')}><Github/>仓库{tree?' · '+tree.paths.length:''}</button></div>
    {busy&&<div className="wsWait"><Loader2 className="spin"/>{busy}<Button label="取消读取" onClick={()=>job.current?.cancel()}><Square/></Button></div>}
    {error&&<div className="wsWarn" role="alert">{error}</div>}
    {page==='saved'&&<>
     {!items.length&&<div className="wsBlank">
       <div className="wsTile"><FolderGit2/></div>
       <h3>把研究记录带进写作台</h3>
       <p>从设计文档、实验表格或代码中选几行。每条摘录都会保留提交版本和行号。</p>
       <button className="primary wsFull" onClick={()=>show('files')}><Github/>连接 GitHub 私库</button>
       <button className="wsLink" onClick={()=>note(true)}><Plus/>手动添加材料</button>
      </div>}
      {items.map(m=><article className="wsCard" key={m.id}>
        <div className="wsBetween"><span className="wsCommit">{m.kind==='git'?<><GitCommitHorizontal/>{m.commit?.slice(0,8)} · {m.range}</>:m.kind==='paper'?'本地论文 · p.'+m.page:'手动记录'}</span>
          <Button label="移除摘录" onClick={()=>remove(m.id)}><Trash2 size={14}/></Button></div>
        <strong className="wsPath">{m.name}</strong><pre className="wsExcerpt">{m.text}</pre>
        {m.link&&<button className="wsLink" onClick={()=>call('link',{url:m.link})}><ExternalLink/>{m.kind==='git'?'查看对应提交':'查看来源'}</button>}
        {m.recordId&&<button className="wsLink" onClick={()=>origin(m.recordId!)}>查看项目记录</button>}
        {m.paperId&&<button className="wsLink" onClick={()=>locate(m)}>定位原文</button>}
      </article>)}
      {!!items.length&&<button className="secondary wsFull" onClick={()=>show('files')}><FolderGit2/>继续从仓库摘录</button>}
     </>}
    {page==='files'&&(!tree?<div className="wsCard gitConnect">
      <h3><Github/>GitHub 仓库</h3>
      <label>仓库<input aria-label="GitHub 仓库" value={repo} autoComplete="off" onChange={e=>change(e.target.value)} maxLength={200} placeholder="owner/repository"/></label>
      <label>分支（可选）<input aria-label="Git 分支" value={branch} onChange={e=>setBranch(e.target.value)} placeholder="远端默认分支" maxLength={150}/></label>
      <button className="primary wsFull" disabled={!!busy||!repo.trim()} onClick={()=>load('remote')}><GitBranch/>读取远端提交</button>
      <p className="wsFine">使用 Git for Windows 已有的登录。仅读取提交目录和你选择的文件，缓存留在本机。这里不需要填写令牌。</p>
      <div className="wsRule"/>
      {saved&&<button className="secondary wsFull" disabled={!!busy} onClick={()=>load('saved')}>打开上次的本地仓库</button>}
      <button className="secondary wsFull" disabled={!!busy} onClick={()=>load('local')}><FolderGit2/>选择本地 Git 仓库</button>
      <p className="wsFine">只查看本地 HEAD，不含未提交的修改。</p>
     </div>:<>
      <div className="gitTreeHead"><div className="wsBetween"><strong>{tree.repo||'本地 Git 仓库'}</strong><button disabled={!!busy} className="wsLink" onClick={()=>{connect(undefined);fail('')}}>切换</button></div>
       <p><GitBranch/>{tree.local?'本地':'远端'} · {gist(tree.branch||'默认分支',25)}<span title={tree.commit}>{tree.commit.slice(0,8)}</span></p>
      </div>
      <div className="wsSearch"><Search/><input aria-label="查找仓库文件" value={input} placeholder="输入路径或文件名" onChange={e=>{set(e.target.value);limit(65)}}/>{input&&<Button label="清空文件搜索" onClick={()=>set('')}><X/></Button>}</div>
      <div className="wsFine">{paths?.length} 个候选文件{tree.truncated?' · 仅前 30,000 项':''} · 已过滤隐藏文件和敏感路径</div>
      <div className="gitFiles">{paths?.slice(0,count).map(p=><button key={p} title={p} disabled={!!busy} onClick={()=>load('file',p)}>
        {/\.(md|txt|tex)$/i.test(p)?<FileText/>:<FileCode2/>}
        <span>{p.split('/').pop()}<small dir="rtl">{p.includes('/')?p.slice(0,p.lastIndexOf('/')):'根目录'}</small></span>
        <ChevronRight/></button>)}</div>
      {(paths?.length||0)>count&&<button className="wsLink wsFull" onClick={()=>limit(count+100)}>显示更多</button>}
    </>)}
    <p className="wsPolicy"><LockKeyhole/>只有发送预览中勾选的摘录正文会交给模型。</p>
    {file&&tree&&<ExtractDialog tree={tree} file={file} close={()=>view(undefined)} add={pin}/>}
    {manual&&<Modal title="添加本地材料" close={()=>note(false)}><div className="wsForm">
       <input aria-label="材料来源" maxLength={200} placeholder="来源，例如实验记录第 3 页" value={name} onChange={e=>title(e.target.value)}/>
       <textarea aria-label="材料内容" maxLength={3200} rows={8} value={text} placeholder="粘贴一段有据可查的记录，请勿包含密码或令牌。" onChange={e=>fill(e.target.value)}/>
       <button className="primary wsFull" disabled={!text.trim()} onClick={()=>{pin({id:newId(),kind:'text',name:name.trim()||'本地材料',text:text.trim()});note(false);fill('');title('')}}><Check/>存入稿件</button>
    </div></Modal>}
 </div>
}
