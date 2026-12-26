import {useContext,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,BookOpen,BookText,Columns2,CornerDownLeft,Feather,FileText,Github,Highlighter,Layers,Library,Loader2,LockKeyhole,MessagesSquare,Network,Paperclip,Plus,Route,Search,SquareTerminal,StickyNote,X} from 'lucide-react'
import type {Paper} from '../types'
import {explain} from '../bridge'
import {Reading,short} from '../catalog'
import {saveBeforeClose} from '../writing/closing'
import {lab,useDesk,labels,type ItemKind} from './types'
import {Finder,Sheet,Blank} from './Sheet'
import './spotlight.css'

type Row={key:string;label:string;meta:string;icon:typeof Search;action:()=>void;snippet?:string;local?:boolean;at?:Location}
type Location={p:Paper;n:number}
type ResearchPoint={
 type:'guide'|'draft'|'note'|'page'|'resource'|'record'|'stop';id:string;title:string;excerpt:string
 paper:string;page:number;kind:string;localOnly:boolean;offset:number;revision:number;section:string
}
const facets={all:'综合',pages:'PDF 全文',reading:'导读与批注',writing:'手稿',records:'讨论与素材',resources:'项目资料',library:'全库题录'}
type Facet=keyof typeof facets
const available=Object.keys(facets) as Facet[]
const nothing:ResearchPoint[]=[]
const fold=(value:string)=>value.trim().toLowerCase()
function MatchText({value,term,shorten=false}:{value:string;term:string;shorten?:boolean}){
 const i=term?value.toLowerCase().indexOf(term):-1
 if(i<0)return <>{value}</>
 const start=shorten&&i>30?Math.max(0,i-22):0
 return <>{start?'…':''}{value.slice(start,i)}<mark>{value.slice(i,i+term.length)}</mark>{value.slice(i+term.length)}</>
}

export function SearchPanel({papers,initial}:{papers:Paper[];initial?:string}){
 const {active,overview,projectPapers,show,write,open,navigate,projects,activate}=useDesk()
 const {catalog}=useContext(Reading)
 const [value,find]=useState(initial||''),[area,filter]=useState<Facet>(active?'all':'library')
 const [point,choose]=useState(''),[left,pin]=useState<Location>()
 const [batch,set]=useState<{key:string;items:ResearchPoint[];error?:string}>()
 const box=useRef<HTMLDivElement>(null)
 const phrase=value.trim().slice(0,256),term=fold(phrase),wide=area==='library'
 const key=[active?.id,area,term].join('\n')
 const asked=!!active&&!!term&&!wide&&(area!=='pages'||[...term].length>1)
 const busy=asked&&key!==batch?.key
 const records=asked&&batch?.key===key?batch.items:nothing
 const reset=()=>{choose('');box.current?.scrollTo(0,0)}
 // Index only display metadata in JS. PDF, annotations and manuscript text
 // remain in SQLite until a project query actually requests a short excerpt.
 const index=useMemo(()=>new Map(projectPapers.map(t=>[t.id,t])),[projectPapers])
 const nameOf=(p:Paper)=>{
   const name=short(p,catalog)
   return name===p.title||fold(p.title).startsWith(fold(name)+':')?p.title:name+' · '+p.title
 }
 const lookup=useMemo(()=>(wide?papers.filter(t=>!t.deletedAt):projectPapers).map(p=>({
     p,text:fold([p.title,p.venue,p.authors,p.year,p.doi,p.arxiv,...p.tags,short(p,catalog),p.abstract].join(' '))
 })),[wide,projectPapers,papers,catalog])
 useEffect(()=>{
    if(!asked)return
    let live=true
    const timer=window.setTimeout(()=>{
      void saveBeforeClose().then(()=>live?lab<{items:ResearchPoint[]}>('find',{
         project:active!.id,query:phrase,area,limit:area==='all'?5:16
      }):null).then(data=>{if(live&&data)set({key,items:data.items})})
       .catch(e=>{if(live)set({key,items:[],error:explain(e)})})
    },54)
    return ()=>{live=false;clearTimeout(timer)}
 },[asked,key,active?.id,phrase,area])
 const rows:Row[]=[]
 function place(label:string,meta:string,icon:typeof Search,action:()=>void){
    if(!term||fold(label+' '+meta).includes(term))rows.push({key:label,label,meta,icon,action})
 }
 const eligible=(p?:Paper,n?:number):Location|undefined=>{
   if(!p?.hasPdf||!index.has(p.id))return
   const page=n||index.get(p.id)?.page||1
   return page>0&&page<=p.pages?{p,n:page}:undefined
 }
 const command=area==='all'||!active
 function projectCommands(){
   if(!active)return
   place('继续研究',active.title+' · 项目交接',ArrowRight,()=>show({view:'handoff'}))
   place('交给 Codex','新增研究任务',MessagesSquare,()=>show({view:'capture',seed:{kind:'question'}}))
   if(projectPapers.filter(p=>p.hasPdf).length>=2)place('论文对读','并排阅读与研究对比',Columns2,()=>show({view:'compare'}))
   place('保存素材',active.title,StickyNote,()=>show({view:'capture'}))
   place('Codex 回传',overview?.unseen?'有新回传':'查看联动记录',MessagesSquare,()=>show({view:'arrivals'}))
   place('GitHub 资料',active.repo||'连接仓库',Github,()=>show({view:'git'}))
   place('精读路线','查看路线',Route,()=>show({view:'trails'}))
 }
 if(command&&!term)projectCommands()
 if((term&&(command||area==='writing'))||(!term&&area==='writing')){
   for(const d of overview?.drafts||[])if(fold(d.title).includes(term))
     rows.push({key:'d'+d.id,label:d.title||'未命名稿件',meta:'第 '+d.revision+' 版',icon:FileText,action:()=>write(d.id)})
 }
 if((!!term&&area==='all')||wide){
   for(const {p} of lookup.filter(t=>t.text.includes(term)).slice(0,wide?70:7)){
     rows.push({key:'paper'+p.id,label:nameOf(p),
      meta:(wide&&!index.has(p.id)?'库内 · ':'')+(p.hasPdf?p.pages+' 页':'题录'),icon:BookOpen,action:()=>open(p),at:eligible(p)})
   }
 }
 for(const hit of records){
   const {type,id,page,kind,offset,section}=hit,p=index.get(hit.paper)
   const row={key:[type,id,section,page,offset].join('/'),label:hit.title,snippet:hit.excerpt.replace(/\s+/g,' ')}
   const pageLabel=(page?' · 第 '+page+' 页':'')
   if(type==='draft'){
     rows.push({...row,meta:'手稿 · v'+hit.revision,icon:Feather,action:()=>write(id,section,false,
        offset<0?undefined:{offset,query:phrase,revision:hit.revision})})
   }else if(type==='record'){
     rows.push({...row,meta:labels[kind as ItemKind],local:hit.localOnly,icon:StickyNote,
       action:()=>show({view:'record',id})})
   }else if(type==='resource'&&p){
     rows.push({...row,meta:short(p,catalog),icon:Paperclip,action:()=>show({view:'resources',paper:p.id,id})})
   }else if(p){
     const name=short(p,catalog)
     const label=kind==='brief'?name+' · '+hit.title:type==='stop'?hit.title:type==='guide'?name:nameOf(p)
     const meta=kind==='brief'?'项目导读':type==='guide'?'精读导读':type==='note'?'批注':type==='stop'?'精读路线':'PDF'
     const icon=type==='guide'?BookText:type==='note'?Highlighter:type==='stop'?Route:FileText
     rows.push({...row,label,meta:meta+pageLabel,icon,at:eligible(p,page),
       action:()=>kind==='brief'?show({view:'brief',paper:p.id,term:value}):open(p,page||undefined,undefined,undefined,type==='note'?{note:id}:type==='page'?{highlight:phrase}:undefined)})
   }
 }
 if(command){
   if(term)projectCommands()
   place('打开论文库','全部论文',Library,()=>navigate('all'))
   place('文献关系','纵向引用与横向对照',Network,()=>navigate('relations'))
   place('写作台','Ctrl J',Feather,()=>write(overview?.drafts[0]?.id))
   place('新建科研项目','项目',Plus,()=>show({view:'project',create:true}))
   place('Codex 联动','本机 MCP',SquareTerminal,()=>show({view:'codex'}))
   for(const p of projects)if(p.id!==active?.id&&fold(p.title+' '+p.id).includes(term))
      rows.push({key:p.id,label:p.title,meta:'切换项目',icon:Layers,action:()=>{void activate(p.id);navigate('home')}})
 }

 if(left&&term&&area==='pages')rows.sort((a,b)=>Number(a.at?.p.id===left.p.id)-Number(b.at?.p.id===left.p.id))
 const current=Math.max(0,rows.findIndex(r=>r.key===point))
 useEffect(()=>{if(point)box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[point,current])
 const compare=(at?:Location)=>{
   if(!at)return
   if(!left||left.p.id===at.p.id){pin(at);return}
   show({view:'compare',left:left.p.id,leftPage:left.n,right:at.p.id,rightPage:at.n})
 }
 const hints:Record<Facet,string>={
   pages:'输入至少两个字符，查找项目内的 PDF 原文。',
   reading:'输入导读、精读路线或批注里的关键词。',
   writing:'搜索这条主线的稿件标题和章节正文。',
   resources:'查找项目资料的标题、来源或说明。',
   records:'搜索项目讨论、素材、决定和修改建议。',
   all:'输入题目或关键词，查找这个项目里的资料。',
   library:'按标题、作者或标签查找书库里的论文。'
 }
 return <Sheet title="快速前往" center actions={<span className="spotScope">{wide?'整个论文库':'当前科研项目'}</span>}>
   <Finder value={value} label="搜索论文、稿件、素材和操作" onChange={s=>{find(s.slice(0,256));reset()}}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing||!rows.length)return
      if(e.key==='Enter'){
         e.preventDefault()
         if(e.ctrlKey&&rows[current]?.at)compare(rows[current].at)
         else rows[current]?.action()
      }
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
         e.preventDefault()
         choose(rows[(current+rows.length+(e.key==='ArrowDown'?1:-1))%rows.length].key)
      }
    }}/>
   {active&&<div className="spotFilters" role="group" aria-label="检索范围">
    {available.map(id=><button key={id} aria-pressed={area===id}
      onClick={()=>{
        filter(id);reset()
        box.current?.closest('dialog')?.querySelector('input')?.focus()
      }}>{facets[id]}</button>)}
    <div className="space"/>{busy&&<Loader2 className="spin"/>}
   </div>}
   {left&&<div className="spotPair"><Columns2/>
     <b>{short(left.p,catalog)} · 第 {left.n} 页</b><span>再选一篇项目论文对读</span><div className="space"/>
     <button aria-label="取消对读" onClick={()=>pin(undefined)}><X/></button>
   </div>}
   <div ref={box} className="labRows commandRows findProject" aria-label="搜索结果">
    {rows.map(({key,label,meta,icon:I,action,at,local,snippet},i)=><div className="spotItem" key={key} data-active={i===current}>
      <button role="option" aria-selected={current===i} onClick={action} className="labRow">
        <I/><span><b><MatchText value={label} term={term}/></b>
          {snippet&&<small><MatchText value={snippet} term={term} shorten/></small>}
        </span>
        {local&&<LockKeyhole aria-label="仅本机"/>}<small title={meta}>{meta}</small>
        {current===i?<CornerDownLeft/>:<i/>}
      </button>
      {at&&<button className="spotPin" onClick={()=>compare(at)} aria-label={(left&&at.p.id!==left.p.id?'与左侧对读':'选为对读左页')+' · '+short(at.p,catalog)+' · '+at.n}
        title={(left&&at.p.id!==left.p.id?'与左侧对读':'选为对读左页')+' · Ctrl Enter'}><Columns2/></button>}
    </div>)}
    {!rows.length&&<Blank>{busy?'正在查找…':!term||area==='pages'&&[...term].length<2?hints[area]:batch?.key===key&&batch.error||'未找到匹配内容。可以换个关键词或切到全库题录。'}</Blank>}
   </div>
   <small className="labKeys spotKeys"><kbd>↑ ↓</kbd>选择 <kbd>Enter</kbd>打开 {active&&<><kbd>Ctrl Enter</kbd>对读</>} <div className="space"/><kbd>Esc</kbd>关闭</small>
 </Sheet>
}
