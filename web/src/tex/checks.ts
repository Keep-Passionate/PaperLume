import type {Section} from '../writing/document'
import {keysOf,visibleSource} from './syntax'
import {figureAt} from './figures'

export type Finding={id:string;name:string;row:number;title:string;detail:string;missing?:string}
type Entry={key:string;row:number}
type Raw=Omit<Finding,'id'|'name'>
type Facts={labels:Entry[];links:Entry[];citations:Entry[];issues:Raw[];figures:number;tables:number}
const cache=new WeakMap<Section,Facts>()
const command=/\\(begin|end|cite[pt]?|nocite|eqref|pageref|ref|label)\{([^{}\n]*)\}|\\(includegraphics|input|include|newcommand|def|write|directlua|usepackage|documentclass|openout)\b|\\.|\$\$?|[{}]/g
const math=new Map([['$','$'],['$$','$$'],['\\(','\\)'],['\\[','\\]']])
const literal=new Set(['\\)','\\]'])

// Sections are immutable in the manuscript editor. Reuse the last scan when
// another section changes. Resolve cross-section links in the second pass.
function inspect(s:Section){
 const remembered=cache.get(s)
 if(remembered)return remembered
 const f:Facts={labels:[],links:[],citations:[],issues:[],figures:0,tables:0}
 const stack:Entry[]=[],braces:number[]=[]
 let start:Entry|undefined
 const add=(row:number,title:string,detail:string)=>{if(f.issues.length<120)f.issues.push({row,title,detail})}
 let row=0
 for(const line of visibleSource(s.text).split('\n')){
   row++
   for(const m of line.matchAll(command)){
     const [raw,op,key,other]=m
     if(op){
       if(!key.trim()){add(row,'命令缺少内容',raw);continue}
       if(op==='begin'){
         stack.push({key,row})
         if(/^figure\*?$/.test(key))f.figures++
         if(/^table\*?$/.test(key))f.tables++
         if(key==='document')add(row,'只需写入正文','排版时会自动添加 document 环境。')
       }else if(op==='end'){
         const last=stack.pop()
         if(!last)add(row,'缺少环境开头',raw)
         else if(last.key!==key)add(row,'环境名称不一致','第 '+last.row+' 行开始了 '+last.key+'，此处结束的是 '+key+'。')
       }else if(op==='label')f.labels.push({key,row})
       else if(op.endsWith('ref'))f.links.push({key,row})
       else for(const k of keysOf(key))if(k!=='*'||op!=='nocite')f.citations.push({key:k,row})
     }else if(other==='includegraphics'){
       if(!figureAt(line))add(row,'请重新插入图片','使用上方的插图工具导入文件，或粘贴 PNG 图片。')
     }else if(other)add(row,'内置模板不支持此命令',raw+' 超出正文模板支持的范围。')
     else if(raw==='{')braces.push(row)
     else if(raw==='}'){if(!braces.pop())add(row,'多了一个右花括号','检查本行的命令与参数。')}
     else if(start?.key===raw)start=undefined
     else if(math.has(raw)&&!start)start={key:math.get(raw)!,row}
     else if(literal.has(raw))add(row,'缺少公式开头',raw)
   }
 }
 for(const b of stack.slice(0,14))add(b.row,'环境没有结束','补上 \\end{'+b.key+'}。')
 if(braces.length)add(braces.at(-1)!,'缺少右花括号','请核对本行开始的命令或分组。')
 if(start)add(start.row,'公式没有结束','补上 '+start.key+'。如需输入美元符号，请使用 \\$。')
 cache.set(s,f)
 return f
}

export function checkManuscript(sections:Section[],missing:string[]){
 const unknown=new Set(missing)
 const labels=new Map<string,number>()
 const checked=sections.filter(s=>s.text.trim()).map(s=>({s,f:inspect(s)}))
 for(const {f} of checked)for(const {key} of f.labels)labels.set(key,(labels.get(key)||0)+1)
 const findings:Finding[]=[]
 let figures=0,tables=0,citations=0,links=0,count=0
 for(const {s,f} of checked){
   const add=(v:Raw)=>{count++;if(findings.length<240)findings.push({id:s.id,name:s.name||'正文',...v})}
   for(const v of f.issues)add(v)
   for(const {key,row} of f.labels){
     if(labels.get(key)!>1)add({row,title:'标签重名',detail:key+' 出现了 '+labels.get(key)+' 次。'})
   }
   for(const {key,row} of f.links)if(!labels.has(key))add({row,title:'交叉引用没有对应标签',detail:key})
   for(const {key,row} of f.citations)if(unknown.has(key))add({row,title:'缺少引用题录',detail:key,missing:key})
   figures+=f.figures;tables+=f.tables;citations+=f.citations.length;links+=f.links.length
 }
 const order=new Map(sections.map((s,i)=>[s.id,i]))
 findings.sort((a,b)=>order.get(a.id)!-order.get(b.id)!||a.row-b.row)
 return {findings,count,figures,tables,citations,links,sections:checked.length}
}
