import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRightLeft,ArrowUpRight,BookOpen,Check,ChevronRight,Database,FolderOpen,Layers3,Loader2,RefreshCw,Search,ShieldCheck,Square,X} from 'lucide-react'
import {call,explain,notify,start,useEvent} from './bridge'
import {Button,Modal} from './ui'
import type {Library,Paper} from './types'
import './zotero.css'

type Row={id:string;title:string;authors:string;year:string;venue:string;groups:string[];zotero:string;pdf:boolean;status:'conflict'|'new'|'arxiv'|'doi'|'title'}
type Review={ticket:string;total:number;groups:{id:string;name:string}[];rows:Row[]}
type Inspection={id:string;state:'same'|'new'|'warning'|'none';note:string;attachments:number;same:number;different:number;missing:number}
type Report={results:{id:string;title:string;message:string;key:string;error:boolean}[];remaining:number}
const labels={new:'新条目',conflict:'需核对',arxiv:'复用 · arXiv',doi:'复用 · DOI',title:'复用 · 同名'}
type Props={papers:Paper[];close:()=>void;refresh:()=>Promise<Library>}
export default function Zotero({papers,close,refresh}:Props){
 const push=!!papers.length
 const [review,set]=useState<Review>(),[result,report]=useState<Report>(),[running,wait]=useState(''),[error,fail]=useState('')
 const [selected,select]=useState(new Set<string>()),[query,search]=useState(''),[group,choose]=useState(''),[target,name]=useState('')
 const [file,include]=useState(true),[confirm,ask]=useState(false),[limit,more]=useState(75)
 const [inspected,inspect]=useState<Record<string,Inspection>>({}),[matched,onlyMatched]=useState(false)
 const job=useRef<ReturnType<typeof start>|undefined>(undefined)
 const rows=useMemo(()=>{
   const q=query.trim().toLowerCase()
   return (review?.rows||[]).filter(r=>(!matched||r.status!=='new')&&(push||!group||r.groups.includes(group))&&(!q||[r.title,r.authors,r.year,r.venue].join(' ').toLowerCase().includes(q)))
 },[review,group,push,query,matched])
 const picked=review?.rows.filter(r=>selected.has(r.id))||[]
 const existing=picked.filter(r=>r.status!=='new').length
 const matches=review?.rows.filter(r=>r.status!=='new'&&r.status!=='conflict').length||0
 const checkedFiles=picked.map(r=>inspected[r.id]).filter(Boolean)
 const destination=review?.groups.find(g=>g.id===group)?.name||''
 const common=push?papers[0]?.collections.filter(c=>papers.every(p=>p.collections.includes(c)))||[]:[]
 useEvent<{job:string;done:number;total:number}>('zoteroProgress',e=>{if(e.job===job.current?.id)wait('已核对 '+e.done+' / '+e.total)})
 async function scan(){
   if(job.current)return
   if(papers.length>100){fail('请分批处理，每次最多选 100 篇。');return}
   set(undefined);report(undefined);fail('');ask(false);inspect({});onlyMatched(false);wait('正在读取 Zotero 的个人文献库…')
   const request=start<Review>('zoteroReview',{ids:papers.map(p=>p.id)})
   job.current=request
   try{
    const data=await request.promise
    set(data)
    select(new Set(push?data.rows.filter(x=>x.status!=='conflict').map(x=>x.id):[]))
    const matching=data.groups.filter(g=>common.includes(g.name.split(' / ').pop()||''))
    choose(push&&matching.length===1?matching[0].id:'')
    name('');search('')
   }catch(e){fail(explain(e))}finally{job.current=undefined;wait('')}
 }
 useEffect(()=>{void scan();return ()=>{void job.current?.cancel()}},[])
 function toggle(id:string){
  const v=new Set(selected)
  if(v.has(id))v.delete(id)
  else if(v.size>=100){notify('每批最多 100 篇');return}
  else v.add(id)
  select(v);ask(false)
 }
 async function compare(){
   if(!review||!selected.size||job.current)return
   const ids=picked.filter(r=>r.status!=='new'&&r.status!=='conflict').map(r=>r.id)
   if(!ids.length)return
   fail('');wait('只读核对附件，不会更改文献库…')
   const req=start<{inspected:Inspection[]}>('zoteroInspect',{ticket:review.ticket,ids})
   job.current=req
   try{
    const response=await req.promise
    inspect(last=>({...last,...Object.fromEntries(response.inspected.map(v=>[v.id,v]))}))
   }catch(e){notify(explain(e))}finally{wait('');job.current=undefined}
 }
 async function send(){
   if(!review||!selected.size||job.current)return
   if(!confirm){ask(true);return}
   fail('');wait(push?'请在 Zotero 窗口中确认授权…':'正在加入研光…')
   const req=start<Report>('zoteroApply',{ids:Array.from(selected),ticket:review.ticket,group,newGroup:target.trim(),file})
   job.current=req
   try{
     report(await req.promise)
     set(undefined)
   }catch(e){fail(explain(e)+' 已完成的部分会保留，请重新检查后继续。');set(undefined)}
   finally{wait('');job.current=undefined;ask(false);if(!push)void refresh()}
 }
 const handleClose=()=>{if(job.current){void job.current.cancel();return}close()}
 return <Modal wide title={push?'在 Zotero 中定位或收录':'从 Zotero 本机库收录'} close={handleClose}>
   <div className="zPane">
    <div className="zRoute"><span><Database/>{push?'研光':'Zotero'}</span><ArrowRightLeft/><span><Layers3/>{push?'Zotero':'研光'}</span>
     <div className="space"/>{review&&<small>已查 Zotero 全库 {review.total} 条</small>}
     <Button label="重新检查" disabled={!!running} onClick={scan}><RefreshCw/></Button>
    </div>
    {running&&<div className="zRunning" role="status"><Loader2 className="spin"/>{running}
      <div className="space"/><Button label="停止当前请求" onClick={()=>job.current?.cancel()}><Square/></Button></div>}
    {error&&<><p className="zError">{error}</p>
       <div className="zRow"><button className="secondary" onClick={()=>call('zoteroOpen')}><ArrowUpRight/>打开 Zotero</button>
        <button className="primary" disabled={!!running} onClick={scan}><RefreshCw/>重试连接</button></div>
       <p className="zPolicy">如未开启本机接口，也可以在 Zotero 导出含附件的 Zotero RDF，在研光的「更多导入方式」中选择书目文件。</p>
    </>}
    {review&&!running&&<>
      {!confirm&&<>
       <div className="zFilters"><label>{push?'目标分类':'筛选来源分类'}
        <select value={group} aria-label="Zotero 分类" onChange={e=>{choose(e.target.value);more(75);if(!push)select(new Set())}}>
         <option value="">{push?'选择分类或在根目录新建':'全部分类'}</option>{review.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select></label>
        <label>{push?'新分类名称（选填）':'研光目标分类（选填）'}
         <input value={target} aria-label="目标分类名称" maxLength={180} placeholder={push?(group?'在所选分类下新建子分类':'输入新分类名称'):'留空则保留原分类层级'} onChange={e=>name(e.target.value)}/></label>
       </div>
       {push&&!!common.length&&<div className="zNames">本机分类 {common.map(c=><button key={c} onClick={()=>{choose('');name(c)}}>{c}</button>)}</div>}
       <div className="zRow"><label className="zSearch"><Search/><input aria-label="检索预览" value={query} placeholder="筛选题名、作者或会议" onChange={e=>{search(e.target.value);more(75)}}/></label>
         <button className="secondary" onClick={()=>select(new Set(rows.filter(r=>r.status!=='conflict').slice(0,100).map(r=>r.id)))}>选择{rows.length>100?'前 100 条':'结果'}</button>
         <button className="lineBtn" onClick={()=>select(new Set())}>清空</button></div>
       <div className="zRow zReviewTools">
        <button className={'zSwitch '+(matched?'active':'')} aria-pressed={matched} onClick={()=>{onlyMatched(v=>!v);more(75)}}>{matched?'显示全部':'只看匹配与冲突'} · {matched?review.rows.length:review.rows.filter(r=>r.status!=='new').length}</button>
        <small>{checkedFiles.length?'已比对 '+checkedFiles.length+' 篇，'+checkedFiles.filter(v=>v.same>0).length+' 篇有相同文件':'可复用 '+matches+' 篇'}</small>
        <div className="space"/>
        <button className="secondary zInspect" onClick={compare} disabled={!existing} title="只读比较所选匹配条目的本机 PDF"><ShieldCheck/>只读核对附件</button>
       </div>
       <div className="zRows">{rows.slice(0,limit).map(r=><div key={r.id} className="zPaper">
           <label><input disabled={r.status==='conflict'} type="checkbox" checked={selected.has(r.id)} onChange={()=>toggle(r.id)}/>
            <div><b title={r.title}>{r.title}</b><small>{[r.venue,r.year,r.authors].filter(Boolean).join(' · ')}</small>
              {inspected[r.id]&&<small className={'zVerdict '+inspected[r.id].state}>{inspected[r.id].note}</small>}
            </div>
            <span className={r.status}>{labels[r.status]}</span></label>
            {r.zotero&&<Button label="在 Zotero 定位" onClick={()=>call('zoteroOpen',{key:r.zotero})}><ArrowUpRight/></Button>}
          </div>)}
         {rows.length>limit&&<button className="lineBtn" onClick={()=>more(n=>n+100)}>查看更多</button>}
         {!rows.length&&<p className="zPolicy">这里没有匹配的文献。</p>}</div>
       <label className="zInclude"><input type="checkbox" checked={file} onChange={e=>include(e.target.checked)}/>同时复制可用的 PDF。已有附件保留，差异单独提示。</label>
      </>}
      {confirm&&<>
       <div className="zPreview">
        <h3>本次将{push?'写入 Zotero':'加入研光'} {selected.size} 篇</h3>
        <p>预计新增 {selected.size-existing} 条，复用 {existing} 条。{file?'缺失的 PDF 会按需补充。':'只收录书目。'}</p>
        <p>目标分类　{push?[destination,target.trim()].filter(Boolean).join(' / ')||'个人文献库':target.trim()||'沿用来源分类'}</p>
       </div>
       <div className="zRows">{picked.map(r=><p key={r.id}>{r.title}</p>)}</div>
      </>}
      <div className="zPolicy"><ShieldCheck/>{push?'只传所选书目及勾选的 PDF。Zotero 可能按其同步设置上传这些内容。首次写入请在 Zotero 授权，单次授权可能需要多次确认。':'仅访问此电脑正在运行的 Zotero。按 DOI、arXiv 和题名查重，遇到冲突保留原记录。'}</div>
      <div className="zButtons">
       {confirm?<button className="secondary" onClick={()=>ask(false)}>返回核对</button>:<small>已选 {selected.size} / {review.rows.length} 篇{picked.some(p=>!rows.includes(p))?'，含筛选外条目':''}</small>}
       <button className="primary" disabled={!selected.size} onClick={send}>{confirm?<><Check/>确认{push?'写入 Zotero':'收录'}</>:<>预览收录<ChevronRight/></>}</button>
      </div>
    </>}
    {result&&<>
      <h3>完成 {result.results.filter(x=>!x.error).length} 篇 · 待核对 {result.results.filter(x=>x.error).length+result.remaining} 篇</h3>
      <div className="zRows zResults">{result.results.map(x=><div key={x.id}><div><b>{x.title}</b><p className={x.error?'zError':''}>{x.message}</p></div>{x.key&&<Button label="在 Zotero 定位" onClick={()=>call('zoteroOpen',{key:x.key})}><ArrowUpRight/></Button>}</div>)}</div>
      <div className="zButtons"><button className="secondary" onClick={scan}>复查书库</button><button className="primary" onClick={close}>完成</button></div>
    </>}
   </div>
 </Modal>
}
