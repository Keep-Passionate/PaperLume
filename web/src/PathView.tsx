import {useContext,useEffect,useMemo,useState} from 'react'
import {ArrowDown,ArrowLeftRight,ArrowUp,ArrowUpRight,BookOpen,ChevronRight,Columns2,GitFork,Loader2,MessagesSquare,Route,Search,X} from 'lucide-react'
import {Reading,citation,short,type Edge} from './catalog'
import {explain,notify} from './bridge'
import {lab,useDesk} from './lab/types'
import {Button} from './ui'
import type {Paper} from './types'
import './path.css'

const modes={citations:'仅引用',forward:'顺向引用',mixed:'包含对照'}
type Mode=keyof typeof modes
type Choice={id:string;distance:number;comparisons:number}
type Side={left:string;right:string;reverse:boolean;edge:Edge}
type Path={from:string;to:string;mode:Mode;found:boolean;steps:Side[];comparisons:number;distance:number;items:{paper:string}[]}
type Props={papers:Paper[];source:Paper;scope:string;focus:(id:string)=>void;groups:Map<string,Paper[]>;version:Edge[]}

export default function PathView({papers,scope,source,focus,groups,version}:Props){
 const desk=useDesk()
 const {catalog}=useContext(Reading)
 const [mode,change]=useState<Mode>('citations'),[term,search]=useState(''),[to,pick]=useState('')
 const [data,load]=useState<Path>(),[list,display]=useState<Choice[]>(),[error,fail]=useState('')
 const [bringing,wait]=useState(false)
 const from=source.id
 const project=scope==='*'||scope==='&'?undefined:scope
 const set=useMemo(()=>new Map(papers.map(t=>[t.id,t])),[papers])
 const name=(p:Paper)=>short(p,catalog)
 const path=data?.to===to&&data.from===from&&data.mode===mode?data:undefined
 const exists=path?.found&&path.items.every(t=>set.has(t.paper))
 const nodes=exists?path.items.map(t=>set.get(t.paper)!):[]
 const eligible=(p:string)=>nodes.length>0&&nodes.every(t=>groups.get(p)?.some(row=>row.id===t.id))
 const own=desk.active&&eligible(desk.active.id)?desk.active.id:desk.projects.find(x=>eligible(x.id))?.id
 const options=useMemo(()=>{
   const info=new Map((list||[]).map(t=>[t.id,t]))
   const q=term.trim().toLowerCase()
   return papers.filter(p=>p.id!==from&&(!q||[catalog[p.id]?.code,p.authors,p.title,p.venue,p.year,...p.tags].join(' ').toLowerCase().includes(q)))
    .map(p=>({p,choice:info.get(p.id),exact:Number(!!q&&(name(p).toLowerCase()===q||p.title.toLowerCase()===q))}))
    .sort((a,b)=>b.exact-a.exact||(a.choice?.distance??99)-(b.choice?.distance??99)||(a.choice?.comparisons??0)-(b.choice?.comparisons??0))
 },[list,term,from,papers,catalog])
 const [limit,expand]=useState(50)
 useEffect(()=>expand(50),[term,mode,from])
 useEffect(()=>{
   let live=true
   fail('');display(undefined)
   void lab<{choices:Choice[]}>('path',{scope,project,from,mode}).then(({choices})=>{
     if(!live)return
     display(choices)
     const suggested=choices.find(t=>t.distance===2&&!t.comparisons)||choices[0]
     pick(id=>id&&id!==from&&set.has(id)?id:suggested?.id||papers.find(p=>p.id!==from)?.id||'')
   }).catch(e=>{if(live)fail(explain(e))})
   return ()=>{live=false}
 },[from,scope,project,mode,version,set])
 useEffect(()=>{
   if(!to||to===from)return
   let live=true
   fail('')
   void lab<Path>('path',{from,to,mode,scope,project}).then(next=>{if(live)load(next)})
      .catch(e=>{if(live)fail(explain(e))})
   return ()=>{live=false}
 },[from,to,mode,scope,project,version])
 function summary(t:Path){
   if(t.comparisons)return '含 '+t.comparisons+' 组横向对照'
   if(t.steps.length===2){
     const [a,b]=t.steps
     if(!a.reverse&&b.reverse)return '共同引用'
     if(a.reverse&&!b.reverse)return '被同一篇论文引用'
   }
   if(t.steps.every(t=>!t.reverse))return t.steps.length===1?'直接引用':'沿引用回溯'
   if(t.steps.every(t=>t.reverse))return t.steps.length===1?'被对方引用':'沿被引方向'
   return '引用网络中的关联'
 }
 async function carry(compare?:Edge){
   if(!own||!path?.found||bringing)return
   wait(true)
   try{
     await desk.activate(own)
     if(compare){
       desk.show({view:'compare',left:compare.from,right:compare.to,leftPage:compare.page})
       return
     }
     const title='核对路径 · '+name(source).slice(0,66)+' 到 '+name(nodes.at(-1)!).slice(0,66)
     const chain=path.steps.map(({edge:e},i)=>{
       const a=set.get(e.from)!,b=set.get(e.to)!
       const link=e.page?'paperlume://project/'+own+'/paper/'+a.id+'?page='+e.page:''
       return (i+1)+'. '+name(a)+(e.kind==='cite'?' 引用 ':' 对照 ')+name(b)+(link?'\n'+link:'')
     }).join('\n')
     const quote=nodes.map(p=>name(p).replace(/\s+/g,' ').slice(0,115)+'\npaperlume://paper/'+p.id).join('\n\n')
     desk.show({view:'capture',seed:{project:own,kind:'question',title,quote,
       body:chain+'\n\n请逐步检查这条文献路径。对真实引用用 paperlume_citation 核对正文和文后条目，说明引用了什么、有哪些限制。横向对照只讨论可比性。用中文总结两端的关联，区分共同数据来源和方法继承，并附上本机可核对的页码。'}})
   }catch(e){notify(explain(e))}finally{wait(false)}
 }
 return <section className="pathView">
  <aside>
   <span className="pathKicker"><Route/>从这篇出发</span>
   <strong title={source.title}>{name(source)}</strong>
   <div className="pathSearch"><Search/><input type="text" autoComplete="off" spellCheck={false} placeholder="按题名或简称找终点" aria-label="查找路径终点" value={term} onChange={e=>search(e.target.value)} onKeyDown={e=>{
     if(e.key==='Enter'&&!e.nativeEvent.isComposing&&options[0])pick(options[0].p.id)
   }}/>{term&&<Button label="清空终点搜索" onClick={()=>search('')}><X/></Button>}</div>
   <div className="pathListing">
   {options.slice(0,limit).map(({p,choice})=><button aria-pressed={to===p.id} key={p.id} onClick={()=>pick(p.id)} title={p.title}>
    <span><b>{name(p)}</b><small>{citation(p)}</small></span>
    {choice?<em>{choice.distance} 步</em>:list?<small>未连接</small>:null}
   </button>)}
   {options.length===0&&<p className="hint">未找到其他论文。</p>}
   {options.length>limit&&<button onClick={()=>expand(v=>v+50)}>显示更多</button>}
   </div>
  </aside>
  <div className="pathPanel">
   <header>
    <div className="pathModes">{(Object.keys(modes) as Mode[]).map(k=><button key={k} aria-pressed={k===mode} onClick={()=>change(k)}>{modes[k]}</button>)}</div>
    <div className="space"/>{own&&<button className="pathAsk" disabled={bringing} onClick={()=>carry()} aria-label="请 Codex 核对路径" title="准备一个带有路径和页码的问题"><MessagesSquare/><span>请 Codex 核对</span></button>}
   </header>
   <div className="pathScroll" key={to+mode}>
    {error?<p className="hint" role="alert">{error}</p>:papers.length<2?<p className="hint">此范围内至少需要两篇论文。</p>:!path?<Loader2 className="spin"/>:
      !exists?<div className="pathBlank"><GitFork/><h3>当前范围内未找到路径</h3>
       <p>已检查八步以内的关系，未计入待确认的引用。{mode==='forward'?'可试试双向查找。':mode==='citations'?'可加入横向对照继续找。':'可以换一篇论文或调整上方的范围。'}</p>
       {mode!=='mixed'&&<button className="secondary" onClick={()=>change(mode==='forward'?'citations':'mixed')}>{mode==='forward'?'允许反向查找':'加入横向对照'}</button>}
      </div>:<>
      <div className="pathIntro"><span className="pathKicker">路径 · {String(path.distance).padStart(2,'0')} 步</span>
       <h2>{summary(path)}</h2>
       <p>{mode==='forward'?'只从引用方走向被引文献。':'箭头指向被引文献。'}{mode==='mixed'?'虚线仅表示横向对照。':''} 此处展示一条最短路径。</p>
      </div>
      <div className="pathSteps">{nodes.map((p,i)=>{
        const step=path.steps[i],e=step?.edge
        return <section key={p.id} style={{'--delay':Math.min(5,i)*38+'ms'} as React.CSSProperties}>
          <div className="pathNode">
            <code>{String(i+1).padStart(2,'0')}</code>
            <button className="pathName" onClick={()=>focus(p.id)} title="在纵向引用中查看此文"><strong>{name(p)}</strong><span>{citation(p)}</span>
            <small>{name(p)===p.title?p.authors:p.title}</small></button>
            <Button label={p.hasPdf?'阅读 '+name(p):'查看 '+name(p)} onClick={()=>desk.open(p)}>{p.hasPdf?<BookOpen/>:<ChevronRight/>}</Button>
          </div>
          {e&&<div className={'pathStep '+e.kind}>
           <i>{e.kind==='compare'?<ArrowLeftRight/>:step.reverse?<ArrowUp/>:<ArrowDown/>}</i>
           <div><b>{e.kind==='compare'?'横向对照':step.reverse?'下文引用上文':'上文引用下文'}</b>
             <p>{e.basis}</p>
             <div className="pathActions">
              {e.page&&set.get(e.from)?.hasPdf&&<button onClick={()=>desk.open(set.get(e.from)!,e.page,undefined,undefined,{highlight:e.indexedQuote||e.quote})}>
                {name(set.get(e.from)!)} · p.{e.page}<ArrowUpRight/></button>}
              {own&&set.get(e.from)?.hasPdf&&set.get(e.to)?.hasPdf&&<button onClick={()=>carry(e)} disabled={bringing}><Columns2/>对读</button>}
             </div>
           </div>
          </div>}
        </section>
      })}</div>
     </>}
   </div>
  </div>
 </section>
}
