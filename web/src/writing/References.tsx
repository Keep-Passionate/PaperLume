import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,BookMarked,BookOpen,Bookmark,BookmarkCheck,Check,ChevronRight,Copy,ExternalLink,FileSearch,Globe2,Languages,Loader2,Quote,Search,Square,X} from 'lucide-react'
import {call,copy,explain,notify,start,useEvent} from '../bridge'
import {Button,Select} from '../ui'
import {classics,rankExamples,moves} from './examples'
import {model,pdfOf,urlOf,uniqueId,type Article,type Draft,type SectionKind} from './document'

export interface Links{
 locate:(a:Article)=>void
 cite:(a:Article)=>void
}
type CatalogueTitle={key:string;title:string;authors:string;venue:string;url:string;pdf:string}
type Found={terms:string[];indexed:number;matched:number;examples:Article[];titles?:CatalogueTitle[]}
type View='classic'|'local'|'online'|'pins'
const editions:Record<string,string>={
 '2026.acl':'ACL 2026','2025.acl':'ACL 2025','2024.acl':'ACL 2024','2023.acl':'ACL 2023','2022.acl':'ACL 2022',
 '2026.emnlp':'EMNLP 2026','2025.emnlp':'EMNLP 2025','2024.emnlp':'EMNLP 2024','2023.emnlp':'EMNLP 2023','2022.emnlp':'EMNLP 2022',
 '2025.naacl':'NAACL 2025','2024.naacl':'NAACL 2024','2022.naacl':'NAACL 2022',
 '2026.icml':'ICML 2026','2025.icml':'ICML 2025','2024.icml':'ICML 2024','2023.icml':'ICML 2023','2022.icml':'ICML 2022',
 '2025.neurips':'NeurIPS 2025','2024.neurips':'NeurIPS 2024','2023.neurips':'NeurIPS 2023','2022.neurips':'NeurIPS 2022'
}

const venues={acl:'ACL',emnlp:'EMNLP',naacl:'NAACL',icml:'ICML',neurips:'NeurIPS'}
function TitleCard({a,open,busy}:{a:CatalogueTitle;open:()=>void;busy:boolean}){
 return <article className="wsCard catalogueCard">
   <div className="wsBetween"><span className="wsVenue">{a.venue}</span><button className="wsLink" onClick={()=>call('link',{url:a.url})}><ArrowUpRight/>原文</button></div>
   <button className="refName" lang="en" onClick={()=>call('link',{url:a.url})}>{a.title}</button>
   <div className="wsFine refAuthor" title={a.authors}>{a.authors}</div>
   <button className="wsLink wsFull" onClick={open} disabled={busy}><FileSearch/>核对 PDF 并提取例句<ChevronRight/></button>
 </article>
}

export function ArticleLinks({a,locate,cite}:{a:Article}&Links){
 return <div className="wsReferences">
   <button onClick={()=>call('link',{url:urlOf(a)})}><ArrowUpRight/>原文</button>
   <button onClick={()=>call('link',{url:pdfOf(a)})} title="在浏览器中打开官方 PDF"><ExternalLink/>PDF · {a.page}</button>
   {a.localId&&<button onClick={()=>locate(a)}><BookOpen/>库内定位</button>}
   <button onClick={()=>cite(a)} title="把引用编号插入正文，来源加入文末参考文献"><Quote/>引用</button>
 </div>
}

function ExampleCard({item:a,pinned,save,locate,cite,full,translated}:{item:Article;pinned:boolean;save:(item:Article)=>void;full?:()=>void;translated:(a:Article)=>void}&Links){
 const [running,set]=useState(''),[draft,delta]=useState(''),[error,fail]=useState('')
 const ref=useRef<ReturnType<typeof start>|undefined>(undefined)
 useEvent<{job:string;part:string}>('delta',e=>{if(e.job===ref.current?.id)delta(s=>s+e.part)})
 useEffect(()=>()=>{void ref.current?.cancel()},[])
 async function translate(){
  if(ref.current)return
  delta('');fail('')
  const task=start<{text:string}>('translate',{model,target:'简体中文',glossary:'',text:a.excerpt})
  ref.current=task;set(task.id)
  try{const {text}=await task.promise;translated({...a,zh:text})}
  catch(e){fail(explain(e));delta('')}finally{ref.current=undefined;set('')}
 }
 return <article className="wsCard refCard">
   <div className="wsBetween"><div className="wsInline"><span className="wsVenue">{a.venue}</span><span className="wsFine">{a.move} · p.{a.page}</span></div>
     <div className="wsInline"><Button label="复制例句" onClick={()=>copy(a.excerpt)}><Copy size={14}/></Button>
     <Button label={pinned?'移出本稿参考':'选为本稿参考'} active={pinned} onClick={()=>save(a)}>{pinned?<BookmarkCheck/>:<Bookmark/>}</Button></div></div>
   <button className="refName" title="打开论文详情" onClick={()=>call('link',{url:urlOf(a)})}>{a.title}</button>
   <p className="refExcerpt" lang="en">{a.excerpt}</p>
   {a.zh||draft?<p className="refZh">{a.zh||draft}</p>:null}
   {!a.zh&&!running&&<button className="wsLink" title="只发送这条公开例句给 GPT‑6.3，使用中等思考力度" onClick={translate}><Languages/>翻译这句 · 中</button>}
   {running&&<button className="wsLink" onClick={()=>ref.current?.cancel()}><Loader2 className="spin"/>停止翻译</button>}
   {!!error&&<p className="wsWarn">{error}</p>}
   <p className="refWhy"><strong>{a.why?'写法优点':'阅读提示'}</strong>{a.why||moves[a.move]}</p>
   {a.caution&&<p className="refWhy caution"><strong>使用条件</strong>{a.caution}</p>}
   <ArticleLinks a={a} locate={locate} cite={cite}/>
   {full&&<button className="wsLink wsFull" onClick={full}><FileSearch/>从这篇官方 PDF 提取相关句<ChevronRight/></button>}
 </article>
}

export function References({doc,kind,save,locate,cite,translated}:{doc:Pick<Draft,'title'|'question'|'examples'>;kind:SectionKind;save:(a:Article)=>void;translated:(a:Article)=>void}&Links){
 const [mode,switchTo]=useState<View>('classic'),[query,type]=useState(''),[edition,pick]=useState('2025.acl')
 const [results,set]=useState<Found>(),[local,fill]=useState<Article[]>(),[parts,read]=useState<Article[]>()
 const [busy,progress]=useState(''),[error,fail]=useState(''),[zh,keep]=useState<Record<string,string>>({})
 const ref=useRef<ReturnType<typeof start>|undefined>(undefined)
 const scroll=useRef<HTMLDivElement>(null)
 const venue=edition.split('.')[1]
 const source=venue==='icml'?'PMLR':venue==='neurips'?'NeurIPS':'ACL Anthology'
 const years=(v:string)=>Object.fromEntries(Object.keys(editions).filter(k=>k.endsWith('.'+v)).map(k=>[k,k.slice(0,4)]))
 function change(v:string){
   if(ref.current)return
   pick(v);set(undefined);read(undefined);fail('')
 }
 const suggestions=useMemo(()=>rankExamples(classics,kind,query||doc.title||doc.question),[kind,query,doc.title,doc.question])
 const items=mode==='classic'?suggestions:mode==='online'?parts||results?.examples:mode==='local'?local:doc.examples
 const tab=(next:View)=>{
   switchTo(next);fail('');read(undefined)
   if(next==='local'&&!local)void search(next)
 }
 useEffect(()=>()=>{void ref.current?.cancel()},[])
 async function search(which=mode,paper?:Pick<Article,'key'>){
    if(ref.current)return
    const library=which==='local'
    if(!library&&!query.trim()){fail('请输入关键词，如 retrieval 或“多跳问答”。');return}
    progress(library?'正在查找本机的主会正文':paper?'正在核对官方 PDF 首页和正文':source==='ACL Anthology'?'正在匹配主会摘要':'正在匹配主会题名')
    fail('');read(undefined)
    if(!paper&&!library)set(undefined)
    const req=start<Article[]|Found>(library?'localExamples':paper?'conferencePaper':'conferenceSearch',
      {section:kind,query:query.trim()||(doc.question||doc.title),edition,key:paper?.key})
    ref.current=req
    try{
      const output=await req.promise
      if(Array.isArray(output)){
        if(library)fill(output)
        else read(output)
      }else set(output)
      requestAnimationFrame(()=>scroll.current?.scrollIntoView({block:'start'}))
    }catch(e){fail(explain(e))}finally{progress('');ref.current=undefined}
 }
 function gotTranslation(a:Article){
   keep(old=>({...old,[uniqueId(a)]:a.zh!}))
   if(doc.examples.some(x=>uniqueId(x)===uniqueId(a)))translated(a)
 }
 return <div className="referencePane">
   <div className="wsPaneHeader"><div><h3>顶会原文</h3><span>按章节和关键词找写法</span></div><BookMarked/></div>
   <div className="wsChips"><button disabled={!!busy} className={mode==='classic'?'active':''} onClick={()=>tab('classic')}>精选</button>
    <button disabled={!!busy} className={mode==='local'?'active':''} onClick={()=>tab('local')}>书库</button>
    <button disabled={!!busy} className={mode==='online'?'active':''} onClick={()=>tab('online')}>主会检索</button>
    <button disabled={!!busy} className={mode==='pins'?'active':''} onClick={()=>tab('pins')}>已选 {doc.examples.length}</button></div>
   {mode==='online'&&<div className="wsBetween wsCatalogue">
     <div className="wsInline"><Select label="主会" options={venues} value={venue} onChange={v=>change(Object.keys(years(v)).find(k=>k.slice(0,4)===edition.slice(0,4))||Object.keys(years(v))[0])}/>
      <Select label="会议年份" options={years(venue)} value={edition} onChange={change}/></div><span className="wsFine">{source}</span>
    </div>}
   {mode!=='pins'&&<div className="wsSearch"><Search/><input aria-label="文献关键词" value={query} placeholder={mode==='classic'?'按关键词重排例句':'例如 retrieval 或多跳问答'} maxLength={260} onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&mode!=='classic'&&!e.nativeEvent.isComposing)void search()}}/>
    {query&&<Button label="清空关键词" onClick={()=>type('')}><X size={14}/></Button>}
    {mode!=='classic'&&<button disabled={!!busy} onClick={()=>search()}>检索</button>}</div>}
   {mode==='online'&&!results&&!busy&&<div className="wsNote"><Globe2/>首次检索读取{source} 官方目录，关键词留在本机。{source==='ACL Anthology'?'检索题名和摘要，可继续提取正文。':'先按题名匹配，再从选中的 PDF 提取例句。'}</div>}
   {mode==='local'&&<div className="wsFine">仅纳入主会 DOI、会名和 PDF 题名一致的 ACL、EMNLP 与 NAACL 正文。自动摘句请核对原页。</div>}
   {mode==='pins'&&!items?.length&&<div className="wsBlank"><div className="wsTile"><Bookmark/></div><h3>为这篇稿件挑选例句</h3><p>点击例句右上角的书签，将它带到下一次写作预览中。</p><button className="wsLink" onClick={()=>tab('classic')}>浏览双语例句</button></div>}
   {error&&<p role="alert" className="wsWarn">{error}</p>}
   <div ref={scroll} className="wsFound">
     {busy&&<div className="wsWait"><Loader2 className="spin"/>{busy}<Button label="取消检索" onClick={()=>ref.current?.cancel()}><Square/></Button></div>}
     {mode==='online'&&results&&!parts&&<p className="wsFine">目录 {results.indexed.toLocaleString()} 篇 · 命中 {results.matched} · {results.titles?'展示 '+results.titles.length+' 篇题名':'展示 '+results.examples.length+' 条摘要例句'}</p>}
     {mode==='online'&&parts&&<button className="wsLink" onClick={()=>read(undefined)}><ArrowLeft/>返回检索结果</button>}
     {mode==='online'&&parts&&<p className="wsFine">自动摘句来自正文前 18 页，已合并换行。请核对原页。</p>}
     {!busy&&!error&&mode!=='pins'&&items&&!items.length&&!(mode==='online'&&!parts&&results?.titles?.length)&&<p className="wsNote">{mode==='online'&&results?.titles&&!parts?'没有匹配的题名。请试试更短的英文关键词。':'没有找到可核对的句子。可换一个关键词或年份。'}</p>}
   </div>
   {mode==='online'&&!parts&&results?.titles?.map(a=><TitleCard key={a.key} a={a} busy={!!busy} open={()=>search(mode,a)}/>)}
   {items?.map(item=>{
     const a=zh[uniqueId(item)]?{...item,zh:zh[uniqueId(item)]}:item
     return <ExampleCard key={uniqueId(a)} item={a} pinned={doc.examples.some(x=>uniqueId(x)===uniqueId(a))} save={save} cite={cite} locate={locate} translated={gotTranslation}
       full={mode==='online'&&!parts&&!busy?()=>search(mode,a):undefined}/>
   })}
 </div>
}
