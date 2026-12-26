export type Effort='low'|'medium'|'high'|'xhigh'|'max'
export const efforts:Record<Effort,string>={low:'低',medium:'中',high:'高',xhigh:'极高',max:'Max'}
export const model='gpt-6.3-astra'
export const newId=()=>crypto.randomUUID().replaceAll('-','')
export type Task='plan'|'sentence'|'paragraph'
export type SectionKind='abstract'|'intro'|'related'|'method'|'experiment'|'results'|'limits'|'conclusion'|'other'
export type Section={id:string;kind:SectionKind;name:string;goal:string;text:string}
export type Article={key:string;title:string;venue:string;authors:string;excerpt:string;page:number;localId:string;move:string;url?:string;pdf?:string;zh?:string;why?:string;caution?:string}
export type Material={destination?:string;recordId?:string;id:string;kind:'git'|'paper'|'text';name:string;text:string;link?:string;commit?:string;range?:string;paperId?:string;page?:number}
export type Alternative={label:string;en:string;zh:string;advantage:string;drawback:string;bestFor:string;evidence:string[]}
export type Answer={diagnosis:string;outline:{heading:string;goal:string}[];examples:{id:string;zh:string;advantage:string;caution:string}[];variants:Alternative[];missing:string[]}
export type ReadingResult={result:Answer;effort:Effort;model:string;cached:boolean}
export type Target={section:string;start:number;end:number;passage:string;context:string}
export type Suggestion=ReadingResult&{id:string;at:string;target:Target;task:Task;examples:Article[];materials:Material[]}
export type LocalRef={bibItem?:string;key:string;paperId:string;title:string;authors:string;venue:string;year:string;doi:string;arxiv:string;url:string}
export type Draft={
 localRefs?:LocalRef[];bibOrder?:string[];byline?:string;texLayout?:'single'|'double';
 id:string;title:string;venue:string;question:string;approach:string;evidence:string;limits:string;sections:Section[];active:string;effort:Effort;
 examples:Article[];materials:Material[];history:Suggestion[];citations:Article[];request:string
}
export type DraftInfo={id:string;title:string;updated:string;revision:number;archived:boolean}
export type Snapshot={id:string;label:string;saved:string;revision:number}
export const dateLabel=(value:string)=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
export const sectionTemplates:[SectionKind,string,string][]=[
 ['abstract','摘要','用最少的句子交代研究问题、主要方法和有证据支持的发现。'],
 ['intro','引言','具体到一个场景，现有方法在哪里失效？说明问题的代价，再引出你的切入点。'],
 ['related','相关工作','按解决问题的思路组织文献，指出最接近的对照和仍未解决的差异。'],
 ['method','方法','先定义输入、目标与条件，再用一个具体例子解释关键步骤。'],
 ['experiment','实验设计','写清样本范围、基线、控制变量与指标，让读者能重复比较。'],
 ['results','结果与分析','从一个有数据支持的观察开始，报告差异、不确定性和异常情况。'],
 ['limits','局限与讨论','什么条件下结论可能不成立？哪些解释还需要额外实验？'],
 ['conclusion','结论','回到开头的问题，只总结已验证的贡献与尚待回答的问题。']
]
export function newSection(name:string,goal='',kind:SectionKind='other'):Section{return {id:newId(),name,goal,kind,text:''}}
export function newDraft():Draft{
 return {id:newId(),title:'',venue:'',question:'',approach:'',evidence:'',limits:'',sections:sectionTemplates.map(([k,n,g])=>newSection(n,g,k)),active:'brief',
  effort:'max',examples:[],materials:[],history:[],citations:[],request:''}
}
export function hydrate(id:string,content:string):Draft{
 const raw=JSON.parse(content)
 if(!Array.isArray(raw.sections))throw Error('稿件章节无法读取，请从备份中恢复。')
 const d={...newDraft(),...raw,id} as Draft
 d.sections=d.sections.map(s=>({...s,id:s.id||newId(),kind:s.kind||'other',name:s.name||'正文',goal:s.goal||'',text:s.text||''}))
 if(!d.sections.length)d.sections=newDraft().sections
 if(!d.sections.some(s=>s.id===d.active))d.active='brief'
 if(!Object.hasOwn(efforts,d.effort))d.effort='max'
 return d
}
export const urlOf=(a:Article)=>a.url||'https://aclanthology.org/'+a.key+'/'
export const pdfOf=(a:Article)=>(a.pdf||'https://aclanthology.org/'+a.key+'.pdf')+'#page='+a.page
export const uniqueId=(a:Article)=>a.key+'-'+a.page+'-'+a.excerpt
export const wordCount=(s:string)=>(s.match(/[\u3400-\u9fff]|[a-zA-Z0-9]+(?:[-'.][a-zA-Z0-9]+)*/g)||[]).length
export const gist=(s:string,n=60)=>s.length>n?s.slice(0,n)+'…':s
export function targetFor(s:Section,start:number,end:number,task:Task):Target{
 const text=s.text
 start=Math.max(0,Math.min(start,text.length));end=Math.max(start,Math.min(end,text.length))
 if(start===end){
   // Never reach across a paragraph break, including a caret on a blank line.
   const cursor=start
   start=cursor===0?0:text.lastIndexOf('\n',cursor-1)+1
   end=text.indexOf('\n',cursor)
   if(end<0)end=text.length
   if(task==='sentence'){
    const part=text.slice(start,end)
    const origin=start
    // Internal spaces after a sentence target the preceding sentence.
    // A caret at the next non-space character belongs to that next sentence.
    let probe=cursor
    if(probe===end||/\s/u.test(text[probe])){
     while(probe>origin&&/\s/u.test(text[probe-1]))probe--
     if(probe>origin)probe--
    }
    for(const hit of part.matchAll(/(?:[。！？!?]+|[.]+(?=[”’」』"')\]]*(?:\s|$)))[”’」』"')\]]*/gu)){
     const punct=origin+hit.index!
     const idx=punct+hit[0].length
     if(hit[0]==='.'){
      const left=text.slice(start,punct)
      const right=text.slice(idx,end)
      if(/(?:\bet al|\be\.g|\bi\.e|\bFig[s]?|\bEq[s]?|\bSec|\bDr|\bMr|\bMrs|\bvs|\bProf|\bRef[s]?|\bNo)$/i.test(left))continue
      if(/\b[A-Z]$/.test(left)&&/^\s+[A-Z][a-z]/.test(right)&&!/\b(?:method|model|system|condition|group|set|variant|option|table|appendix|case) [A-Z]$/i.test(left))continue
     }
     if(idx<=probe)start=idx
     else {end=idx;break}
    }
   }
 }
 while(start<end&&/\s/u.test(text[start]))start++
 while(end>start&&/\s/u.test(text[end-1]))end--
 const passage=text.slice(start,end)
 return {section:s.id,start,end,passage,context:text.slice(Math.max(0,start-44),start)+'\u241f'+text.slice(end,end+44)}
}
export function appliesTo(s:Section|undefined,t:Target){
 return !!s&&s.id===t.section&&s.text.slice(t.start,t.end)===t.passage&&
    s.text.slice(Math.max(0,t.start-44),t.start)+'\u241f'+s.text.slice(t.end,t.end+44)===t.context
}
export function makeInput(d:Draft,target:Target,task:Task,examples:Article[],materials:Material[]){
 const s=d.sections.find(s=>s.id===target.section)
 const info={task,section:s?.name||'研究简报',title:d.title.trim(),venue:d.venue.trim(),question:d.question.trim(),
  approach:d.approach.trim(),evidence:d.evidence.trim(),limits:d.limits.trim(),passage:target.passage,request:d.request.trim(),
  examples:examples.map(({title,venue,excerpt},i)=>({id:'P'+(i+1),title,venue,excerpt})),
  materials:materials.map(({text},i)=>({id:'M'+(i+1),text}))}
 return {data:info,input:JSON.stringify(info)}
}
export function withOutline(d:Draft,outline:Answer['outline']){
 // Preserve existing sections with user prose, even if the generated headings differ.
 const filled=d.sections.filter(s=>s.text.trim())
 const fresh=outline.map(({heading,goal})=>newSection(heading,goal,sectionTemplates.find(t=>heading.includes(t[1]))?.[0]||'other'))
 return {sections:[...filled,...fresh],active:fresh[0]?.id||d.active}
}
export function bibliography(d:Draft){
 return d.citations.map((a,i)=>'['+(i+1)+'] '+(a.authors?a.authors+'. ':'')+a.title+'. '+a.venue+'. '+urlOf(a))
}
export function markdown(d:Draft){
 const body=['# '+(d.title||'未命名稿件'),...d.sections.filter(s=>s.text.trim()).map(s=>'## '+s.name+'\n\n'+s.text.trim())]
 if(d.citations.length)body.push('## 参考文献',...bibliography(d))
 return body.join('\n\n')+'\n'
}
