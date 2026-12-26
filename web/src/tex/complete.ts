import {visibleSource} from './syntax'
import type {LocalRef,Section} from '../writing/document'

type Mode='command'|'environment'|'cite'|'label'
export type Prefix={mode:Mode;from:number;to:number;query:string;close:string;hasArgs?:boolean}
export type Completion={title:string;detail:string;text:string;left:number;right:number;ref?:LocalRef}

export function prefix(text:string,at:number,force=false):Prefix|undefined {
 if(at<0||at>text.length)return
 const line=text.slice(Math.max(0,at-320),at).split('\n').at(-1)!
 if(/(?:^|[^\\\d])%/.test(line))return
 const right=text.slice(at,at+140)
 const inner=line.match(/(?<!\\)\\(cite[pt]?|nocite|ref|eqref|pageref|begin)\{([^{}\\\n]*)$/)
 if(inner){
   const [,cmd,raw]=inner
   const mode=cmd==='begin'?'environment':cmd.endsWith('ref')?'label':'cite'
   const query=(mode==='cite'?raw.split(',').at(-1)!:raw).trimStart()
   if(query.length>92||/[\x00-\x1f]/.test(query))return
   const suffix=right.match(/^[a-zA-Z0-9:._+*-]*/)?.[0]??''
   const trailing=right[suffix.length]
   const close=trailing===','?'':'}'
   const to=at+suffix.length+Number(trailing==='}')
   return {mode,query,from:at-query.length,to,close}
 }
 const m=line.match(/(?<!\\)\\([a-zA-Z]*)$/)
 if(!m&&!force)return
 const query=m?.[1]??''
 if(!force&&query.length<2)return
 const to=at+(m?right.match(/^[a-zA-Z]+/)?.[0]?.length||0:0)
 return {mode:'command',from:at-(m?.[0].length||0),to,query,close:'',hasArgs:text[to]==='{'||text[to]==='['}
}

const actions=[
 ['cite','引用论文','{◇}'],['ref','交叉引用','{◇}'],['eqref','引用公式','{◇}'],['label','标记编号','{◇}'],
 ['frac','分式','{◇a◇}{b}'],['sum','求和','_{◇i=1◇}^{n} '],['sqrt','平方根','{◇x◇}'],
 ['begin','插入环境','{◇}'],['section','章节','{◇标题◇}'],['subsection','小节','{◇小节标题◇}'],
 ['subsubsection','子节','{◇小标题◇}'],['paragraph','段标题','{◇标题◇}'],['caption','图注或表注','{◇描述◇}'],
 ['textbf','加粗','{◇文字◇}'],['textit','斜体','{◇文字◇}'],['emph','强调','{◇文字◇}'],['text','公式内文字','{◇text◇}'],
 ['mathbf','加粗符号','{◇x◇}'],['mathbb','黑板粗体','{◇R◇}'],['mathcal','花体','{◇L◇}'],['mathrm','正体','{◇text◇}'],
 ['operatorname','算子名','{◇op◇}'],['overline','上划线','{◇x◇}'],['hat','估计量','{◇x◇}'],
 ['item','列表项',' '],['footnote','脚注','{◇注释◇}'],['url','网址','{◇}'],['centering','居中',''],['noindent','取消首行缩进',' '],
 ['argmax','取最大值','_{◇x◇} '],['argmin','取最小值','_{◇x◇} '],['left','成对括号','(◇\\right)'],
 ['max','最大值',''],['min','最小值',''],['exp','指数',''],['log','对数',''],
 ['alpha','α',''],['beta','β',''],['gamma','γ',''],['delta','δ',''],['epsilon','ε',''],['lambda','λ',''],['theta','θ',''],
 ['sigma','σ',''],['tau','τ',''],['phi','φ',''],['omega','ω',''],['Delta','Δ',''],['Sigma','Σ',''],
 ['cdot','·',''],['times','×',''],['infty','∞',''],['approx','≈',''],['leq','≤',''],['geq','≥',''],['rightarrow','→',''],
 ['boldsymbol','粗体数学符号','{◇x◇}'],['toprule','表首横线',''],['midrule','中间横线',''],['bottomrule','表尾横线','']
]
const environments=[
 ['equation','编号公式','◇x = y◇'],['equation*','无编号公式','◇x = y◇'],['align','多行对齐','◇a &= b◇ \\\\\n  c &= d'],
 ['align*','无编号对齐','◇a &= b◇ \\\\\n  c &= d'],['itemize','项目列表','\\item ◇第一项◇'],['enumerate','编号列表','\\item ◇第一项◇'],
 ['cases','分段函数','◇x, & x > 0◇ \\\\\n  0, & x \\leq 0'],['table','表格','\\centering\n  \\caption{◇表格标题◇}\n  \\begin{tabular}{lc}\n  \\toprule\n  Name & Value \\\\\n  \\bottomrule\n  \\end{tabular}'],
 ['figure','插图环境','\\centering\n  \\caption{◇图注◇}'],['abstract','摘要','◇摘要◇'],['quote','引文','◇引文◇']
]
function item(title:string,detail:string,s:string,ref?:LocalRef):Completion{
 const pieces=s.split('◇')
 const [pre,selected,post]=pieces.length===3?pieces:[pieces[0],'',pieces[1]||'']
 return {title,detail,text:pre+selected+post,left:pre.length,right:pre.length+selected.length,ref}
}
export function complete(p:Prefix,sections:Section[],slots:Map<string,LocalRef>,project:Set<string>){
 const q=p.query.toLowerCase()
 const items:Completion[]=[]
 if(p.mode==='cite'){
   const list:{r:LocalRef;rank:number}[]=[]
   for(const [key,r] of slots){
     const normal=key.toLowerCase()
     const score=!q?3:normal===q?0:normal.startsWith(q)?1:normal.includes(q)?2:
        (r.title+' '+r.authors+' '+r.year).toLowerCase().includes(q)?3:4
     if(score>3)continue
     list.push({r,rank:score*2+Number(!project.has(r.paperId))})
   }
   for(const {r} of list.sort((a,b)=>a.rank-b.rank).slice(0,7))
     items.push(item(r.key,[r.venue,r.year,r.title].filter(Boolean).join(' · '),r.key+p.close,r))
 }else if(p.mode==='label'){
   for(const s of sections){
     if(!s.text.includes('\\label{'))continue
     for(const m of visibleSource(s.text).matchAll(/(?<!\\)\\label\{([a-zA-Z0-9_.:+-]{1,120})\}/g)){
       const key=m[1]
       if(!key.toLowerCase().includes(q)||items.some(v=>v.title===key))continue
       const line=s.text.lastIndexOf('\n',m.index)
       if(s.text.slice(line+1,m.index).trim().startsWith('%'))continue
       items.push(item(key,s.name+' · 第 '+(s.text.slice(0,m.index).split('\n').length)+' 行',key+p.close))
       if(items.length===7)return items
     }
   }
 }else{
   for(const [name,detail,tail] of p.mode==='command'?actions:environments){
     if(!name.toLowerCase().startsWith(q))continue
     if(p.mode==='environment')items.push(item(name,detail,name+'}\n  '+tail+'\n\\end{'+name+'}'))
     else items.push(item('\\'+name,detail,'\\'+name+(p.hasArgs?'':tail)))
   }
   items.sort((a,b)=>Number(!a.title.replace('\\','').startsWith(p.query))-Number(!b.title.replace('\\','').startsWith(p.query)))
 }
 return items.slice(0,7)
}
