import katex from 'katex'
import {visibleSource} from './syntax'
import {displayLabels,figureAt} from './figures'

// Only KaTeX can generate markup from math, with trust disabled. Source text,
// diagnostic details and citation keys are escaped in every other context.
export type RenderRequest={id:number;source:string;numbers:Record<string,number>}
export type RenderReply={id:number;html:string;problems:{line:number;reason:string}[];elapsed:number}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
const formulaCache=new Map<string,string>()
let bytes=0
function formula(value:string,display:boolean){
 const key=(display?'D':'I')+value
 const prior=formulaCache.get(key)
 if(prior)return prior
 if(value.length>8500)throw Error('公式较长，请使用 PDF 编译查看。')
 const out=katex.renderToString(value,{
    displayMode:display,trust:false,strict:'ignore',throwOnError:true,maxSize:14,maxExpand:500,output:'htmlAndMathml',
    macros:{'\\R':'\\mathbb{R}','\\N':'\\mathbb{N}','\\E':'\\mathbb{E}','\\bm':'\\boldsymbol{#1}',
       '\\mathds':'\\mathbb{#1}','\\argmax':'\\mathop{\\mathrm{arg\\,max}}','\\argmin':'\\mathop{\\mathrm{arg\\,min}}'}
 })
 if(out.length>320000)throw Error('公式排版超出快速预览范围。')
 if(bytes+out.length>2600000||formulaCache.size>=180){formulaCache.clear();bytes=0}
 formulaCache.set(key,out);bytes+=out.length
 return out
}
const mathOpen=/^\s*(\\\[|\$\$|\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|displaymath)\})/
const block=/^\s*(?:\\(?:begin\{|end\{|item\b|includegraphics\b|label\b|centering\b|section|subsection|subsubsection|paragraph|caption)|#{1,4}\s|[-*]\s|\$\$|\\\[|%)/
const plainCodes=/\\(textbf|emph|textit|texttt|underline|textnormal|cite|citet|citep|eqref|ref|label|url|footnote)\{([^{}]*)\}|\*\*([^*]+)\*\*|\\\((.+?)\\\)|(?<!\\)\$((?:\\.|[^$\\])+)\$|\\([$&#_%{}])|\\\\/g
const renderTag:Record<string,string>={textbf:'strong',textit:'em',emph:'em',texttt:'code',underline:'u',url:'code',textnormal:'span',footnote:'small'}

export function renderText({id,source,numbers}:RenderRequest):RenderReply{
 const started=performance.now()
 const problems:RenderReply['problems']=[]
 const lines=visibleSource(source.replace(/\r\n?/g,'\n')).split('\n')
 let n=0,no=0,mathCount=0,outputSize=0
 const {labels,captions}=displayLabels(lines)
 function problem(line:number,reason:string){
   if(problems.length<25&&!problems.some(x=>x.line===line&&x.reason===reason))problems.push({line,reason})
 }
 function math(src:string,display:boolean,line:number){
   try{
     if(++mathCount>380)throw Error('本节公式较多，其余请在编译稿中查看。')
     const out=formula(src.trim(),display)
     if(outputSize+out.length>4700000)throw Error('本节剩余公式请在 PDF 中查看。')
     return out
   }catch(e){
     const message=(e instanceof Error?e.message:'请核对公式').replace(/^KaTeX parse error:\s*/i,'').slice(0,120)
     problem(line,message)
     return '<code class="mathError">'+escape(src)+'</code>'
   }
 }
 function inline(v:string,line:number){
   let output='',idx=0
   for(const m of v.matchAll(plainCodes)){
      const end=m.index!
      output+=escape(v.slice(idx,end)).replaceAll('~','&nbsp;');idx=end+m[0].length
      const op=m[1],value=m[2]||''
      if(op==='cite'||op==='citep'||op==='citet'){
         if(!value.trim()){output+='<span class="weakRef">[…]</span>';continue}
         const codes=value.split(',').map(k=>k.trim())
         output+=codes.map(key=>{
           const seq=Object.hasOwn(numbers,key)?numbers[key]:0
           if(!seq)problem(line,'题录未匹配 · '+key.slice(0,66))
           return '<button class="quickCite'+(seq?'':' error')+'" data-ref="'+escape(key)+'">['+(seq||'?')+']</button>'
         }).join('')
      }else if(op==='eqref'||op==='ref'){
         const target=labels.get(value)
         output+=target?(op==='eqref'?'('+target+')':target):'<span class="weakRef">'+escape(value)+'</span>'
      }else if(op==='label')continue
      else if(renderTag[op]){
         const tag=renderTag[op]
         output+='<'+tag+'>'+escape(value)+'</'+tag+'>'
      }else if(m[3])output+='<strong>'+escape(m[3])+'</strong>'
      else if(m[4]||m[5])output+=math(m[4]||m[5],false,line)
      else if(m[6])output+=escape(m[6])
      else output+='<br/>'
   }
   return output+escape(v.slice(idx)).replaceAll('~','&nbsp;')
 }
 const html:string[]=[]
 let listKind='',listIndex=0
 while(n<lines.length){
   if(outputSize>4800000||html.length>4500){problem(n+1,'本节较长，剩余内容请编译 PDF 查看。');break}
   const raw=lines[n++],line=n,s=raw.trim()
   if(!s||s.startsWith('%'))continue
   function emit(tag:string,text:string,cls=''){
     html.push('<'+tag+' data-row="'+line+'"'+(cls?' class="'+cls+'"':'')+'>'+text+'</'+tag+'>')
     outputSize+=text.length
   }
   if(s.startsWith('\\includegraphics')){
     const picture=figureAt(s)
     if(!picture){
       problem(line,'请用插图按钮选择本机图片。')
       emit('code','插图路径不受支持','mathError')
     }else{
       emit('figure','<img src="'+picture.url+'" style="width:'+picture.percent+'%" alt="本机插图" decoding="async"/><span>图片缺失，请重新插入</span>','quickImage')
     }
     continue
   }
   const opening=s.match(mathOpen)
   if(opening){
     const op=opening[1],env=opening[2]
     const end=env?'\\end{'+env+'}':op==='$$'?'$$':'\\]'
     let current=s.slice(op.length),found=false,after=''
     const parts:string[]=[]
     for(;;){
       const k=current.indexOf(end)
       if(k>=0){found=true;parts.push(current.slice(0,k));after=current.slice(k+end.length);break}
       parts.push(current)
       if(n===lines.length)break
       current=lines[n++]
     }
     if(!found){problem(line,'公式缺少结束标记 '+end);emit('code',escape(s),'mathError');n=line;continue}
     let content=parts.join('\n').replace(/\\label\{[^{}]*\}/g,'')
     if(env&&/^(?:align|gather|multline)/.test(env))content='\\begin{aligned}'+content+'\\end{aligned}'
     const numbered=env&&env!=='displaymath'&&!env.endsWith('*')
     emit('div',math(content,true,line)+(numbered?'<small>('+(++no)+')</small>':''),'quickMath')
     if(after.trim()&&!/^\s*\\label/.test(after))emit('p',inline(after,line))
     continue
   }

   const heading=s.match(/^\\(section|subsection|subsubsection|paragraph|caption)\*?\{(.*)\}$/)
   if(heading){
     emit(heading[1]==='section'?'h3':heading[1]==='caption'?'figcaption':'h4',(captions.get(line)||'')+inline(heading[2],line));continue
   }
   const markdown=s.match(/^(#{1,4})\s+(.+)$/)
   if(markdown){emit(markdown[1].length===1?'h3':'h4',inline(markdown[2],line));continue}
   const table=s.match(/^\\begin\{tabular\*?\}/)
   if(table){
     const cells=[s.replace(/^\\begin\{tabular\*?\}\{[^}]+\}/,'')]
     while(n<lines.length&&!cells.at(-1)!.includes('\\end{tabular'))cells.push(lines[n++])
     const data=cells.join('\n').split('\\end{tabular')[0].replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g,'')
     const body=data.split(/\\\\/).filter(x=>x.trim()).map((row,i)=>'<tr>'+row.split(/(?<!\\)&/).map(c=>'<td>'+inline(c.trim(),line+i)+'</td>').join('')+'</tr>').join('')
     emit('div','<table><tbody>'+body+'</tbody></table>','quickTable')
     continue
   }
   const list=s.match(/^\\begin\{(itemize|enumerate|description)\}/)
   if(list){listKind=list[1];listIndex=0;continue}
   if(/^\\end\{(itemize|enumerate|description)\}/.test(s)){listKind='';continue}
   if(/^(?:\\item\b|[-*]\s)/.test(s)){
     const bullet=listKind==='enumerate'?(++listIndex)+'.':'•'
     emit('p','<span>'+bullet+'</span>'+inline(s.replace(/^(?:\\item\b|[-*]\s)\s*/,''),line),'quickLi');continue
   }
   if(/^\\(?:(begin|end)\{(?:table|figure|center|abstract|quote|flushright|flushleft)\*?\}|centering\b|noindent\s*$|label\{)/.test(s))continue
   const p=[s]
   while(n<lines.length&&lines[n].trim()&&!block.test(lines[n]))p.push(lines[n++].trim())
   emit('p',p.map((part,i)=>inline(part,line+i)).join(' '))
 }
 return {id,html:html.join(''),problems,elapsed:performance.now()-started}
}
