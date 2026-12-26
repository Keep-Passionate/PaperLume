import {useEffect,useMemo,useState} from 'react'
import {ArrowRight,BookOpenCheck,Check,ChevronDown,ChevronRight,Copy,FilePenLine,FilePlus2,GitBranch,Lightbulb,Loader2,LockKeyhole,MessageSquareQuote,Minus,PenLine,Plus,Send,ShieldCheck,Sparkles,Square,TriangleAlert,Waypoints} from 'lucide-react'
import {copy} from '../bridge'
import {Button,Menu,Modal,Select} from '../ui'
import {appliesTo,dateLabel,efforts,gist,makeInput,uniqueId,type Article,type Draft,type Effort,type Material,type Suggestion,type Target,type Task} from './document'
import {classics,rankExamples} from './examples'
import {ArticleLinks,type Links} from './References'

export type Proposal={draft:Draft;target:Target;task:Task}
export type Submission={target:Target;task:Task;effort:Effort;input:string;examples:Article[];materials:Material[];fresh:boolean}
export type Running={id:string;at:number;effort:Effort;count:number;cancel:()=>void}
export const taskNames:Record<Task,string>={plan:'提纲与开头',sentence:'句子写法',paragraph:'段落写法'}
const fields={title:'暂定题目',venue:'目标会议',question:'研究问题',approach:'思路与方法',evidence:'现有证据',limits:'研究边界',passage:'原文',request:'写作偏好'}

export function EffortSelect({value,change}:{value:Effort;change:(e:Effort)=>void}){
 return <div className="wsEffort" aria-label="思考力度">{Object.entries(efforts).map(([v,name])=>
    <button key={v} title={'思考力度 · '+name} aria-pressed={v===value} className={v===value?'chosen':''} onClick={()=>change(v as Effort)}>{name}</button>)}</div>
}

export function PreviewDialog({proposal,close,send}:{proposal:Proposal;close:()=>void;send:(s:Submission)=>void}){
 const {draft:d,target,task}=proposal
 const options=useMemo(()=>d.examples.length?d.examples:rankExamples(classics,d.sections.find(s=>s.id===target.section)?.kind||'intro',d.title||d.question).slice(0,2),[proposal])
 const [chosen,set]=useState<Article[]>(options.slice(0,4)),[checked,check]=useState<Material[]>([])
 const [effort,select]=useState(d.effort),[fresh,force]=useState(false)
 const {data,input}=makeInput(d,target,task,chosen,checked)
 const goal=taskNames[task]
 const error=!d.title.trim()&&!d.question.trim()&&!d.approach.trim()&&!d.evidence.trim()&&!d.request.trim()&&!target.passage?
 '请先写一个题目、研究问题或一小段原文。':target.passage.length>9000?'单次原文最多 9,000 字符，请缩小选区。':input.length>28000?'素材较长，请减少本次勾选的材料。':''
 return <Modal title={'发送预览 · '+goal} close={close} wide>
  <div className="wsForm submission">
   <div className="wsBetween"><strong>GPT-6.3 Astra</strong><EffortSelect value={effort} change={select}/></div>
   <div className="wsPreview">
     <p className="wsFine">写作位置 · {data.section}</p>
     {(Object.keys(fields) as (keyof typeof fields)[]).filter(k=>data[k]).map(k=><div key={k}><b>{fields[k]}</b><p>{data[k]}</p></div>)}
   </div>
   <div className="wsBetween"><strong>{d.examples.length?'已选顶会原句':'建议搭配的公开例句'} · {chosen.length}/4</strong>
     <button className="wsLink" onClick={()=>set(chosen.length?[]:options.slice(0,4))}>{chosen.length?'清空':'选中前四条'}</button></div>
   {options.map(a=><label key={uniqueId(a)} className="wsChoice"><input type="checkbox" checked={chosen.includes(a)} disabled={!chosen.includes(a)&&chosen.length>=4} onChange={e=>set(e.target.checked?[...chosen,a]:chosen.filter(x=>x!==a))}/>
     <span><b>{a.venue} · {a.title}</b>{a.excerpt}</span></label>)}
   {!!d.materials.length&&<><strong>本地摘录 · {checked.length}/4</strong>
     <p className="wsFine">默认全部不发。勾选后只发送所示摘录正文，文件名、仓库地址和提交号留在本机。</p>
     {d.materials.map(m=><label className="wsChoice" key={m.id}><input type="checkbox" checked={checked.includes(m)} disabled={!checked.includes(m)&&checked.length>=4} onChange={e=>check(e.target.checked?[...checked,m]:checked.filter(x=>x!==m))}/>
       <span><b>{m.name} {m.range}</b>{m.text}</span></label>)}</>}
   <details><summary>查看完整用户输入 · {input.length.toLocaleString()} 字符</summary><pre className="wsExcerpt">{JSON.stringify(data,null,2)}</pre></details>
   <label className="wsInline wsFine"><input type="checkbox" checked={fresh} onChange={e=>force(e.target.checked)}/>跳过本地缓存，重新生成</label>
   <div className="wsPolicy"><LockKeyhole/>仅以上输入和固定的写作指令用于本次请求。通过 OpenAI API 计费，关闭服务端响应存储。{effort==='max'?'Max 可能需要一分钟以上。':''}</div>
   {error&&<p className="wsWarn">{error}</p>}
   <div className="wsBetween"><button className="secondary" onClick={close}>返回编辑</button>
     <button className="primary" disabled={!!error} onClick={()=>send({target,task,effort,input,examples:chosen,materials:checked,fresh})}><Send/>确认生成 · {efforts[effort]}</button>
   </div>
  </div>
 </Modal>
}
export function Waiting({running}:{running:Running}){
 const [seconds,time]=useState(0)
 useEffect(()=>{const t=setInterval(()=>time(Math.floor((Date.now()-running.at)/1000)),500);return ()=>clearInterval(t)},[running.at])
 return <div role="status" className="wsWaiting"><div className="wsBetween"><span><Loader2 className="spin"/>{running.count<0?'正在连接 OpenAI':running.count===0?'正在生成写作建议':'正在接收建议'} · {seconds} 秒</span>
   <Button label="停止生成" onClick={running.cancel}><Square/></Button></div>
   <div className="wsActivity"/><p>GPT-6.3 · {efforts[running.effort]}　{running.count>0?'已收到 '+running.count+' 个字符':'可继续编辑，建议不会覆盖正文。'}</p></div>
}

type CoachProps=Links&{
 d:Draft;choose:(id:string)=>void;current:string;request:(task?:Task)=>void;
 edit:(effort:Effort)=>void;preference:(s:string)=>void;apply:(s:Suggestion,text:string,append:boolean)=>void;outline:(s:Suggestion)=>void;
 switchTo:(name:'paper'|'source')=>void;running?:Running;error:string;settings:()=>void;online:boolean
}
export function Coach({d,current,choose,request,edit,preference,apply,outline,locate,cite,switchTo,running,error,settings,online}:CoachProps){
 const item=d.history.find(s=>s.id===current)||d.history[0]
 const target=item?d.sections.find(s=>s.id===item.target.section):undefined
 const valid=!!item&&appliesTo(target,item.target)
 const brief=d.active==='brief'
 const [language,languageSet]=useState('en')
 return <div className="wsCoach">
    <div className="wsPaneHeader"><div><h3>写作助手</h3><span>GPT-6.3 Astra · 思考力度</span></div><span className={'wsOnline '+(online?'ok':'')}>{online?'已配置':'待连接'}</span></div>
    <EffortSelect value={d.effort} change={edit}/>
    {!online&&<button className="wsLink" onClick={settings}>前往偏好设置连接 API<ChevronRight/></button>}
    {running&&<Waiting running={running}/>}
    {error&&<div className="wsWarn" role="alert">{error}</div>}
    <div className="wsRequest">
      <textarea aria-label="写作偏好" rows={2} maxLength={1000} value={d.request} onChange={e=>preference(e.target.value)}
        placeholder="写作偏好，例如先讲失败案例，再引出研究问题"/>
      <div className="wsBetween">
       <div className="wsInline"><button title="选择顶会参考" onClick={()=>switchTo('paper')}><BookOpenCheck/>{d.examples.length||'参考'}</button>
        <button title="管理本地证据" onClick={()=>switchTo('source')}><GitBranch/>{d.materials.length||'证据'}</button></div>
       <button className="primary" onClick={()=>request()} disabled={!!running}><Sparkles/>{brief?'构思提纲':'生成 3 种写法'}</button>
      </div>
    </div>
    {!item&&!running&&<div className="coachStart">
     <h4>从空白稿到第一段</h4>
     <div className="wsSteps">
       <div><span>1</span><div><strong>把问题写具体</strong><p>在研究简报里先写清对象、比较和你要观察的变化。</p></div></div>
       <button onClick={()=>switchTo('paper')}><span>2</span><div><strong>看顶会作者怎么组织</strong><p>按章节找原句、中译和写法优点，随时回到原页。</p></div><ChevronRight/></button>
       <button onClick={()=>switchTo('source')}><span>3</span><div><strong>用你的研究记录核对</strong><p>从私库挑选证据，只在本次发送前勾选需要的片段。</p></div><ChevronRight/></button>
     </div>
     <p className="wsPolicy"><ShieldCheck/>每次生成前都能检查发送内容，采纳建议前自动保留原稿。</p>
    </div>}
    {item&&<>
     <div className="wsBetween wsResponseHead"><span>{taskNames[item.task]} · {efforts[item.effort]}{item.cached?' · 本机缓存':''}</span>
      <Select cls="historyList" label="往期建议" options={Object.fromEntries(d.history.map((r,i)=>[r.id,(i===0?'最近 · ':'')+dateLabel(r.at)]))} value={item.id} onChange={choose}/>
     </div>
     <div className="wsAssessment"><div><Lightbulb/>编辑建议</div>
         {item.target.passage&&<details><summary>当时的原句 · {gist(item.target.passage,27)}</summary><p>{item.target.passage}</p></details>}
         <p>{item.result.diagnosis}</p>
     </div>
     {!!item.result.outline.length&&<div className="wsCard wsOutlineSuggest"><h4>建议提纲</h4>
       {item.result.outline.map((o,i)=><div key={i}><strong>{i+1}. {o.heading}</strong><p>{o.goal}</p></div>)}
       <button className="secondary wsFull" onClick={()=>outline(item)}><Waypoints/>预览并采用提纲</button>
     </div>}
     {!!item.result.examples.length&&<details className="wsAnalysis"><summary>原文与中文拆解 · {item.result.examples.length}</summary>
       {item.result.examples.map(x=>{
          const a=item.examples[Number(x.id.slice(1))-1]
          return a&&<article className="wsCard refCard" key={x.id}><span className="wsVenue">{x.id} · {a.venue}</span>
           <strong className="refName">{a.title}</strong><p className="refExcerpt" lang="en">{a.excerpt}</p><p className="refZh">{x.zh}</p>
           <p className="refWhy"><strong>写法优点</strong>{x.advantage}</p><p className="refWhy caution"><strong>使用条件</strong>{x.caution}</p>
           <ArticleLinks a={a} locate={locate} cite={cite}/></article>
       })}</details>}
     {!!item.materials.length&&<details className="wsAnalysis"><summary>本次证据 · {item.materials.length}</summary>{item.materials.map((m,i)=><div key={m.id} className="wsCard"><strong className="wsPath">M{i+1} · {m.name} {m.range}</strong><pre className="wsExcerpt">{m.text}</pre></div>)}</details>}
     <div className="wsBetween"><strong>三种写法</strong><Select label="采纳语言" options={{en:'采纳英文',zh:'采纳中文',both:'中英双语'}} value={language} onChange={languageSet}/></div>
     {!valid&&<p className="wsNote">原段落已变动。你可以复制建议，或追加到选中的章节。</p>}
     {valid&&target&&<p className="wsFine">采纳到《{target.name}》{item.target.passage?'，替换原选区':'，插入开头'}。</p>}
     {item.result.variants.map((v,i)=>{
       const text=language==='en'?v.en:language==='zh'?v.zh:v.en+'\n\n'+v.zh
       return <article key={i} className="wsCard variant">
         <div className="wsBetween"><span className="wsInline"><i>{'ABC'[i]}</i><strong>{v.label}</strong></span>
           <Button label="复制此写法" onClick={()=>copy(text)}><Copy size={14}/></Button></div>
         <p lang="en" className="refExcerpt">{v.en}</p><p className="refZh">{v.zh}</p>
         <p className="refWhy"><strong>优点</strong>{v.advantage}</p><p className="refWhy caution"><strong>缺点</strong>{v.drawback}</p>
         <p className="refWhy use"><strong>适用</strong>{v.bestFor}</p>
         {!!v.evidence.length&&<span className="wsFine">关联摘录 · {v.evidence.join('、')}</span>}
         <div className="wsVariantActions">
          {valid&&<button className="primary" onClick={()=>apply(item,text,false)}><Check/>采纳 {['A','B','C'][i]}</button>}
          <button className="secondary" onClick={()=>apply(item,text,true)}><Plus/>{brief?'加入引言':'追加到本节'}</button>
         </div>
       </article>
     })}
     {!!item.result.missing.length&&<div className="wsCard wsMissing"><h4><TriangleAlert/>仍需核对</h4>{item.result.missing.map((s,i)=><p key={i}>{s}</p>)}</div>}
     <p className="wsFine">模型可能出错。已检查编号是否存在，仍需核对摘录是否支持结论。</p>
    </>}
 </div>
}
