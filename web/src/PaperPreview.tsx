import {useContext,useEffect,useRef,useState} from 'react'
import {ArrowRight,ArrowUpRight,BookOpen,ChevronLeft,ChevronRight,Copy,FilePlus2,Languages,Loader2,Network,PenLine,Star,X} from 'lucide-react'
import {Reading,citation,sourceLink} from './catalog'
import {call,copy,explain,start,useEvent,type Patch,type Preferences} from './bridge'
import type {Paper} from './types'
import {Button} from './ui'
import {Paperclip} from 'lucide-react'
import {useDesk} from './lab/types'
import {ProjectBrief} from './lab/ProjectBrief'
import {usePageIntent} from './lab/usePageIntent'

interface Props{
 paper:Paper;rows:Paper[];peek:(p:Paper)=>void;dismiss:()=>void;patch:Patch
 open:(p:Paper,page?:number)=>void;edit:(p:Paper)=>void;attach:(p:Paper)=>void;prefs:Preferences
}
function Abstract({p,prefs}:{p:Paper;prefs:Preferences}){
 const {catalog}=useContext(Reading)
 const chinese=(p.abstract.match(/[\u3400-\u9fff]/g)?.length||0)>p.abstract.length*.32
 const [text,write]=useState(''),[error,warn]=useState(''),[busy,wait]=useState(false)
 const job=useRef<ReturnType<typeof start>|undefined>(undefined)
 useEvent<{job:string;part:string}>('delta',e=>{if(e.job===job.current?.id)write(v=>v+e.part)})
 useEffect(()=>()=>{void job.current?.cancel();job.current=undefined},[])
 async function translate(){
   if(!p.abstract||job.current)return
   const request=start<{text:string}>('translate',{model:prefs.model,target:'简体中文',glossary:prefs.glossary,text:p.abstract})
   job.current=request;write('');warn('');wait(true)
   try{const out=await request.promise;if(job.current===request)write(out.text)}
   catch(e){if(job.current===request){warn(explain(e));write('')}}
   finally{if(job.current===request){job.current=undefined;wait(false)}}
 }
 if(!p.abstract)return null
 return <section className="peekAbstract"><h3>{chinese&&catalog[p.id]?"中文导读":"摘要"}
  {chinese?null:busy?<button onClick={()=>job.current?.cancel()}><Loader2 className="spin"/>停止翻译</button>:text?<button onClick={()=>write('')}><X/>收起译文</button>:<button onClick={translate} title="仅将摘要和设置的术语表发送给翻译模型"><Languages/>翻译摘要</button>}
 </h3>
 {error&&<p className="error">{error}</p>}
 {text&&<p className="peekTranslation" lang="zh-CN">{text}</p>}
 <p lang={chinese?'zh-CN':'en'}>{p.abstract}</p></section>
}
export function PaperPreview({paper:p,rows,peek,dismiss,open,patch,edit,attach,prefs}:Props){
 const box=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null)
 const {catalog,graph}=useContext(Reading)
 const desk=useDesk()
 const anticipate=usePageIntent(prefs,false,p.id)
 const i=rows.findIndex(item=>item.id===p.id)
 const guide=catalog[p.id],link=sourceLink(p,catalog)
 const move=(n:number)=>{if(rows[i+n])peek(rows[i+n])}
 useEffect(()=>{const el=box.current!;el.showModal();return ()=>el.close()},[])
 useEffect(()=>{body.current?.scrollTo(0,0)},[p.id])
 return <dialog className="peek" ref={box} aria-label="论文速览"
   onCancel={e=>{e.preventDefault();dismiss()}}
   onMouseDown={e=>{if(e.target===box.current&&e.clientX<box.current.getBoundingClientRect().left)dismiss()}}
   onKeyDown={e=>{
     if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.nativeEvent.isComposing)return
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}
     if(e.key===' '&&!e.defaultPrevented&&!(e.target as HTMLElement).closest('button')){e.preventDefault();dismiss()}
   }}>
  <header><BookOpen/><strong>论文速览</strong>
   {i>=0&&<><small>{i+1} / {rows.length}</small><Button label="上一篇论文" disabled={!i} onClick={()=>move(-1)}><ChevronLeft/></Button>
   <Button label="下一篇论文" disabled={i+1>=rows.length} onClick={()=>move(1)}><ChevronRight/></Button></>}
   <div className="space"/><Button label="关闭速览" onClick={dismiss}><X/></Button>
  </header>
  <div className="peekBody" ref={body}>
   <div key={p.id} className="peekPaper">
    <div className="peekVenue"><b>{citation(p)}</b>{p.pages>0&&<span>{p.pages} 页</span>}<div className="space"/>
     <Button label={p.starred?'取消星标':'加星标'} cls={p.starred?'starred':''} onClick={()=>patch(p.id,{starred:!p.starred})}><Star fill={p.starred?'currentColor':'none'}/></Button>
    </div>
    <h2 lang="en">{p.title}</h2>
    {p.authors&&<p className="peekBy">{p.authors}</p>}
    <div className="peekLinks">
     {link&&<button onClick={()=>call('link',{url:link})}><ArrowUpRight/>原文</button>}
     <button onClick={()=>{dismiss();desk.show({view:'resources',paper:p.id})}}><Paperclip/>补充资料 {p.resourceCount||''}</button>
     <button onClick={()=>{dismiss();graph(p)}}><Network/>查看关系</button>
     <button aria-label="复制链接" title="复制链接" onClick={()=>copy('paperlume://paper/'+p.id)}><Copy/><span>复制链接</span></button>
     <button aria-label="编辑" title="编辑" onClick={()=>{dismiss();edit(p)}}><PenLine/><span>编辑</span></button>
    </div>
    <ProjectBrief paper={p} dismiss={dismiss} anticipate={anticipate}/>
    {guide?.jumps?.length&&p.hasPdf?<section className="peekRoute">
     <h3>精读路线</h3>
     {guide.jumps.map((j,k)=><button key={k} onPointerEnter={e=>anticipate(e,p,j.page)} onClick={()=>{dismiss();open(p,j.page)}}><b>P{j.page}</b><span>{j.comment}</span><ArrowRight/></button>)}
    </section>:null}
    <Abstract p={p} prefs={prefs}/>
    {!!p.collections.length&&<div className="peekFolders">{p.collections.join('　/　')}</div>}
   </div>
  </div>
  <footer><span>{p.hasPdf?p.openedAt?'上次读到第 '+p.page+' 页':'尚未开始阅读':'仅有题录'}</span>
   {p.hasPdf?<button className="primary" onPointerEnter={e=>anticipate(e,p)} onClick={()=>{dismiss();open(p)}}>{p.openedAt?'继续阅读':'打开论文'}<ArrowRight/></button>:
   <button className="primary" onClick={()=>{dismiss();attach(p)}}><FilePlus2/>添加 PDF</button>}
  </footer>
 </dialog>
}
