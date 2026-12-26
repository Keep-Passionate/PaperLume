import {screen} from './screens'
import {ModeOptions} from './Appearance'
import {Reading,sourceLink} from './catalog'
import {useState,useContext,useEffect,type ReactNode} from 'react'
import {Archive,Check,ChevronRight,CircleAlert,CircleCheck,Database,FilePlus2,FolderOpen,Loader2,RefreshCw,Trash2} from 'lucide-react'
import type {Collection,ImportEntry,ImportResult,Library,Paper} from './types'
import type {ImportOp} from './main'
import {call,defaults,explain,exportPapers,notify,targets,type Info,type Preferences,type Patch} from './bridge'
import {Modal,Palette,Select} from './ui'

const Zotero=screen(()=>import('./Zotero')).View
export type Overlay={kind:'zotero';papers:Paper[]}|{kind:'settings'}|{kind:'edit';paper?:Paper}|{kind:'collection';group?:Collection}|{kind:'export';papers:Paper[]}
 |{kind:'preview';ticket:string;filename:string;entries:ImportEntry[]}|{kind:'report';summary:string;errors:string[]}
 |{kind:'batch';papers:Paper[];done:()=>void}|{kind:'confirm';title:string;detail:string;apply:()=>Promise<void>}
interface Props {
 data:Overlay;info:Info;prefs:Preferences;setPref:(k:string,v:string)=>Promise<void>;close:()=>void;collections:Collection[]
 patch:Patch;choose:(s:string)=>void;refresh:()=>Promise<Library>;recheck:()=>Promise<Info>
 runImport:(op:ImportOp,extra?:Record<string,unknown>)=>Promise<void>
}
const swatches=['#228574','#6194d9','#8e79cf','#d29749','#d87389','#71879a']
type Stats={indexed:number;failed:number;pending:number;translations:number}
export function Dialogs({data:d,info,prefs,setPref,close,collections,patch,choose,refresh,recheck,runImport}:Props){
 const {catalog}=useContext(Reading)
 const [error,err]=useState(''),[loading,run]=useState(false)
 const original=d.kind==='edit'?d.paper:undefined
 const group=d.kind==='collection'?d.group:undefined
 const [color,paint]=useState(group?.color||swatches[0]),[name,rename]=useState(group?.name||'')
 const [selected,select]=useState<string[]>(original?.collections||[])
 const [confirm,ask]=useState(false),[include,includePdf]=useState(true)
 const [config,change]=useState({...prefs}),[tab,setTab]=useState('翻译')
 const [status,tell]=useState(''),[stats,setStats]=useState<Stats>()
 const [issues,report]=useState<Array<{id:string;error:string}>>([])
 const [test,setTest]=useState(''),[checking,check]=useState(false)
 const [entry,setEntry]=useState({title:original?.title||'',authors:original?.authors||'',year:original?.year||'',venue:original?.venue||'',doi:original?.doi||'',arxiv:original?.arxiv||'',abstract:original?.abstract||'',tags:original?.tags.join(', ')||''})
 async function act(work:()=>Promise<void>,exit=true){
   if(loading)return
   run(true);err('')
   try{await work();if(exit)close()}catch(e){err(explain(e))}finally{run(false)}
 }
 async function inspect(){
    const [s,items]=await Promise.all([call<Stats>('stats'),call<{id:string;error:string}[]>('indexErrors')])
    setStats(s)
    if(!items.length){report([]);return}
    const lib=await call<Library>('library')
    const byId=new Map(lib.papers.map(p=>[p.id,p.title]))
    report(items.map(it=>({...it,error:[byId.get(it.id),it.error].filter(Boolean).join(' · ')})))
 }
 useEffect(()=>{if(d.kind==='settings'){void recheck();void inspect()}},[])
 const wrap=(title:string,content:ReactNode,submit?:()=>Promise<void>,ok='保存',wide=false,del=false)=>
   <Modal title={title} wide={wide} close={()=>{if(!loading)close()}}>
     <form onSubmit={e=>{e.preventDefault();if(submit)void act(submit)}}>
       <div className="dialogBody">{content}</div>
       {error&&<div className="error">{error}</div>}
       <div className="actions"><button type="button" className="secondary" onClick={close} disabled={loading}>{submit?'取消':'关闭'}</button>
        {submit&&<button className={'primary '+(del?'remove':'')} type="submit" disabled={loading}>{loading&&<Loader2 className="spin"/>}{ok}</button>}
       </div>
     </form>
   </Modal>
 if(d.kind==='zotero')return <Zotero papers={d.papers} refresh={refresh} close={close}/>
 if(d.kind==='report')return wrap(d.summary,<><p className="muted">以下 {d.errors.length} 项需要注意</p>{d.errors.slice(0,100).map((s,i)=><p key={i} className="report">{s}</p>)}</>)
 if(d.kind==='confirm')return wrap(d.title,<p>{d.detail}</p>,d.apply,'确认删除',false,true)
 if(d.kind==='preview'){
   const count=d.entries.filter(e=>e.attachment).length
   return wrap('导入文献预览',<>
     <p className="muted">{d.filename} · {d.entries.length} 条文献 · {count} 个 PDF 路径</p>
     <ol className="preview">{d.entries.slice(0,8).map((entry,i)=><li key={i}>{entry.title||entry.doi||entry.arxiv}</li>)}</ol>
     {count>0&&<label className="checkLine"><input type="checkbox" checked={include} onChange={e=>includePdf(e.target.checked)}/>复制导出目录内的 PDF 附件</label>}
     <p className="hint">按 DOI、arXiv 编号和标题查重。要迁移分类、笔记和 PDF，请从 Zotero 导出 RDF，并勾选文件和笔记。每条文献仅关联第一份可用的 PDF。</p>
   </>,async()=>{void runImport('addBatch',{entries:d.entries,ticket:d.ticket,includePdf:include})},'导入 '+d.entries.length+' 条',true)
 }
 if(d.kind==='export'){
  const formats={bib:['BibTeX','.bib · LaTeX 引用'],ris:['RIS','.ris · 文献管理软件'],json:['CSL JSON','.json · 结构化书目'],md:['Markdown','.md · 书目、页码和批注']}
  return wrap('导出 '+d.papers.length+' 篇文献',<div className="choices">{(Object.keys(formats) as Array<keyof typeof formats>).map(k=><button key={k} type="button" disabled={loading} onClick={()=>act(()=>exportPapers(k,d.papers))}><b>{formats[k][0]}</b><small>{formats[k][1]}</small><ChevronRight/></button>)}</div>)
 }
 if(d.kind==='collection')return wrap(group?'编辑分类':'新建分类',<>
    <label className="field">分类名称<input required autoFocus maxLength={200} placeholder="例如，文献综述" value={name} onChange={e=>rename(e.target.value)}/></label>
    <div className="field">标识颜色<Palette options={swatches} value={color} onChange={paint}/></div>
    {group&&<button type="button" className="danger line" onClick={()=>confirm?act(async()=>{await call('removeCollection',{id:group.id});choose('all');await refresh()}):ask(true)}><Trash2/>{confirm?'再次点击删除分类，论文会保留':'删除分类'}</button>}
   </>,async()=>{const r=await call<Collection>('collection',{id:group?.id,name,color});await refresh();choose(r.id)})
 const memberships=<div className="field">所在分类
  <div className="tags">{collections.map(c=><button type="button" key={c.id} className={selected.includes(c.name)?'on':''} onClick={()=>select(selected.includes(c.name)?selected.filter(n=>n!==c.name):[...selected,c.name])}>
   {selected.includes(c.name)&&<Check size={14}/>}{c.name}</button>)}</div>
  <input placeholder="也可以输入新分类名称" maxLength={250} value={name} onChange={e=>rename(e.target.value)}/>
 </div>
 const names=[...new Set([...selected,name.trim()].filter(Boolean))]
 if(d.kind==='batch')return wrap('将 '+d.papers.length+' 篇论文加入分类',memberships,async()=>{
  if(!names.length)throw Error('请选择分类或填写新分类名称。')
  for(const p of d.papers)await patch(p.id,{collections:[...new Set([...p.collections,...names])]})
  await refresh();d.done()
 },'加入分类')
 if(d.kind==='edit'){
  async function saveEntry(){
   if(!entry.title.trim())throw Error('请填写文献标题。')
   const fields={...entry,tags:[...new Set(entry.tags.split(/[,，;；]/).map(s=>s.trim()).filter(Boolean))],collections:names}
   if(original)await patch(original.id,fields)
   else {const r=await call<ImportResult>('addEntry',{entry:fields});notify(r.duplicate?'已复用现有条目':'已创建文献条目');choose('all')}
   await refresh()
  }
  const field=(key:keyof typeof entry,label:string,example='')=><label className="field">{label}
    <input value={entry[key]} required={key==='title'} autoFocus={key==='title'} placeholder={example} onChange={e=>setEntry({...entry,[key]:e.target.value})}/></label>
  return wrap(original?'文献信息':'新建文献条目',<>
   {original&&sourceLink(original,catalog)&&<div className="sourceLine"><button type="button" className="link" onClick={()=>call('link',{url:sourceLink(original,catalog)})}>访问论文来源 <ChevronRight/></button>{catalog[original.id]&&<p className="hint">{catalog[original.id].provenance}</p>}</div>}
   {field('title','标题')}{field('authors','作者','多位作者用分号分隔')}
   <div className="pair">{field('year','年份')}{field('venue','期刊或会议')}</div>
   <div className="pair">{field('doi','DOI')}{field('arxiv','arXiv ID')}</div>
   <label className="field">摘要<textarea rows={3} value={entry.abstract} onChange={e=>setEntry({...entry,abstract:e.target.value})}/></label>
   {field('tags','标签','用逗号分隔')}{memberships}
   {original&&!original.hasPdf&&<button type="button" className="secondary" disabled={loading} onClick={()=>act(async()=>{await saveEntry();close();void runImport('importPdf',{attachTo:original.id})},false)}><FilePlus2/>保存并添加 PDF 附件</button>}
  </>,saveEntry,'保存',true)
 }
 const options=Object.fromEntries(targets.map(t=>[t,t]))
 async function testAccess(){
  check(true);setTest('')
  try{
    const state=await recheck()
    if(!state.keyAvailable){setTest('未检测到可用密钥。请关联 TXT 或在本机输入密钥。');return}
    const r=await call<{text:string;cached:boolean}>('translate',{test:true,model:config.model,target:'简体中文',text:'Evidence from two independent sources.',glossary:''})
    setTest((r.cached?'来自本地缓存 · ':'已收到译文 · ')+r.text)
  }catch(e){setTest(explain(e))}finally{check(false)}
 }
 return wrap('偏好设置',<>
   <div className="tabs">{['翻译','外观','本地数据','快捷键'].map(t=><button type="button" key={t} className={tab===t?'active':''} onClick={()=>{setTab(t);tell('');ask(false)}}>{t}</button>)}</div>
   {tab==='翻译'?<>
    <div className={'keyState '+(info.keyAvailable?'ready':'')}>{info.keyAvailable?<CircleCheck/>:<CircleAlert/>}
     <div><b>{info.keySource==='environment'?'已读取 OPENAI_API_KEY':info.keySource==='session'?'已启用本次密钥':info.keySource==='local'?'已读取本机加密密钥':info.keySource==='file'?'已关联本机密钥文件':'尚未配置本地翻译密钥'}</b><p>环境变量优先，密钥不写入文献库。</p></div>
     <button className="secondary" type="button" onClick={async()=>{const s=await recheck();tell(s.keyAvailable?'已检测到密钥':'进程、用户和系统环境均未检测到密钥。')}}><RefreshCw/>重新检测</button>
    </div>
    {!info.keyAvailable&&<p className="hint">云端保险库与本机分开。可在 Windows 设置用户变量 OPENAI_API_KEY，或点击下方按钮，在系统窗口输入密钥。</p>}
    <div className="buttonRow" style={{marginBottom:16}}><button type="button" className="secondary" onClick={async()=>{if(await call('bindFile')){const r=await recheck();tell(r.keySource==='file'?'已关联原始文件。移动或改名后请重新选择。':'已关联，现有环境变量或本机加密密钥优先。');setTest('')}}}>关联密钥 TXT</button>
    <button type="button" className="secondary" onClick={async()=>{if(await call('promptKey')){const r=await recheck();tell(r.keyAvailable?'本地翻译配置已更新。':'已清除本机密钥。');setTest('')}}}>{info.keyAvailable?'管理本机密钥':'在本机输入密钥'}</button></div>
    <div className="pair">
     <label className="field">OpenAI 模型<input required list="models" value={config.model} onChange={e=>change({...config,model:e.target.value})}/><datalist id="models"><option value="gpt-6.3-astra"/><option value="gpt-6.2-sol"/><option value="gpt-6-luna"/><option value="gpt-5.4-mini"/></datalist></label>
     <div className="field">目标语言<Select label="目标语言" options={options} value={config.target} onChange={target=>change({...config,target})}/></div>
    </div>
    <div className="modelChoices">
     {[[defaults.model,'旗舰'],['gpt-6.2-sol','均衡'],['gpt-6-luna','轻量']].map(([id,name])=><button key={id} type="button" aria-pressed={id===config.model} onClick={()=>change({...config,model:id})}>
        <span>{name}{id===defaults.model&&<em>默认</em>}</span><small>{id}</small>
     </button>)}
    </div>
    {config.model.trim()==='gpt-6.3-astra'&&<div className="reasonBox"><b>翻译思考力度</b><span>中</span><small>medium</small></div>}
    <label className="field">术语表<textarea rows={2} maxLength={2000} value={config.glossary} placeholder={'每行一对术语，例如\nworking memory = 工作记忆'} onChange={e=>change({...config,glossary:e.target.value})}/></label>
    <p className="hint">点击翻译时，所选文本和术语表会发送到 OpenAI，可能产生 API 费用。测试使用一条内置短句。已完成的译文会保存在本机。</p>
    <button className="secondary" type="button" disabled={checking} onClick={testAccess}>{checking?<Loader2 className="spin"/>:null}测试翻译</button>
    {test&&<p className="hint">{test}</p>}
   </>:tab==='外观'?<>
     <ModeOptions value={config.theme} change={theme=>change({...config,theme})}/>
     <div className="field">界面动效<Select label="界面动效" options={{auto:'跟随系统',off:'减少动态效果'}} value={config.motion} onChange={motion=>change({...config,motion})}/></div>
     <div className="field">论文预载<Select label="论文预载" options={{intent:'悬停与精读下一站',off:'仅点击后读取'}} value={config.preloadPage} onChange={preloadPage=>change({...config,preloadPage})}/></div>
     <p className="hint">指针停在工作台阅读按钮时，或进入精读路线后，空闲时最多预备一个本地页面。不会更新阅读记录或发送翻译。</p>
     <div className="field">列表密度<Select label="列表密度" options={{normal:'舒展',dense:'紧凑'}} value={config.density} onChange={density=>change({...config,density})}/></div>
   </>:tab==='本地数据'?<>
     <div className="path"><Database/>{info.root}</div>
     <p className="hint">PDF 副本、批注、全文索引和译文均保存在此目录。备份包含回收站和缓存，请妥善保管。</p>
     <div className="buttonRow"><button type="button" className="secondary" onClick={()=>call('folder')}><FolderOpen/>打开目录</button>
     <button type="button" className="secondary" disabled={loading} onClick={()=>act(async()=>{tell('备份中…');tell(await call('backup')?'已保存完整备份':'已取消')},false)}><Archive/>备份为 ZIP</button></div>
     {stats&&<div className="buttonRow"><p className="muted">正文已索引 {stats.indexed} 篇 · 排队 {stats.pending} 篇 · 失败 {stats.failed} 篇 · 缓存 {stats.translations} 条</p>
       <button className="link" type="button" onClick={inspect} title="刷新索引状态"><RefreshCw/></button></div>}
     {issues.map(item=><div className="buttonRow" key={item.id}><p className="report" style={{flex:1}}>{item.error}</p>
      <button type="button" className="link" onClick={()=>act(async()=>{await call('reindex',{id:item.id});await inspect();tell('已加入后台索引队列。')},false)}>重建索引</button></div>)}
     <button type="button" className="danger line" onClick={()=>confirm?act(async()=>{await call('clearTranslations');tell('译文缓存已清空');setStats(await call<Stats>('stats'));ask(false)},false):ask(true)}><Trash2/>{confirm?'再次点击确认清空缓存':'清空译文缓存'}</button>
     <p className="hint">研光 PaperLume {info.version} · Windows x64</p>
   </>:<div className="shortcuts">{[['Ctrl J','前往写作台'],['Ctrl S','保存稿件'],['Ctrl Enter','预览写作请求'],['Ctrl Shift F','专注写作'],['Ctrl K','项目搜索或当前文献库'],['Ctrl Shift K','在任意页面搜索科研项目'],['Ctrl O','导入 PDF'],['Ctrl ,','打开设置'],['Ctrl A','在书库选择所有结果'],['Ctrl F','查找论文中的文字'],['双击段落','选中段落并显示翻译工具'],['Alt T','翻译当前选文'],['Alt H','高亮当前选文'],['F11','切换专注阅读'],['Esc','关闭浮层或返回文献库']].map(([key,label])=><div key={key}><span>{label}</span><kbd>{key}</kbd></div>)}</div>}
   {status&&<p className="hint">{status}</p>}
  </>,async()=>{
    if(!/^[a-zA-Z0-9._:-]{1,120}$/.test(config.model.trim()))throw Error('请填写有效模型名称。')
    for(const k of ['model','target','glossary','density','motion','preloadPage','theme'])if(config[k]!==prefs[k])await setPref(k,config[k].trim())
  },'保存设置',true)
}
