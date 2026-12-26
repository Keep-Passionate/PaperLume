// Keep plain prose usable without changing TeX math, macro arguments or table syntax.
// Newlines are never added or removed here, so compiler diagnostics map to the editor.
const markup=/\\(?:begin|end)\{(?:align(?:at|ed|edat)?|gather(?:ed)?|equation|multline|math|displaymath|array|[pbBvV]?matrix|smallmatrix|cases|split|tabular)\*?\}|\\(?:cite[pt]?|nocite|label|ref|eqref|pageref|bibitem|url)\{[^{}\n]*\}|\\.|\$\$?|\*\*[^*\n]+\*\*|[&#_%]/g
const citers=/\\(cite[pt]?|nocite)\{([^{}\n]+)\}/g
export const keysOf=(value:string)=>value.split(',').map(k=>k.trim()).filter(Boolean)
// Preview, editor and reference discovery share the same convention for
// escaped percent signs and numeric percentages in mixed prose/TeX input.
// Retain physical line breaks so diagnostics point to the original source.
export function visibleSource(text:string){
 if(!text.includes('%'))return text
 return text.replace(/\\url\{[^{}\n]*\}|\\.|\d%|%[^\n]*/g,token=>token[0]==='%'?'':token)
}
export function citationKeys(text:string){
 const keys:string[]=[]
 if(!text.includes('\\'))return keys
 for(const m of text.matchAll(/\\(?:cite[pt]?|nocite)\{([^{}\n]+)\}|\\.|\d%|%[^\n]*/g)){
   if(m[1])for(const key of keysOf(m[1]))keys.push(key)
 }
 return keys
}
export function numberedText(text:string,numbers:Record<string,number>){
 return text.replace(citers,(cmd,op,keys:string)=>{
   if(op==='nocite')return ''
   const list=keysOf(keys)
   if(!list.length||list.some(k=>!Object.hasOwn(numbers,k)))return cmd
   return '['+list.map(k=>numbers[k]).join(', ')+']'
 })
}
export function editorBody(text:string,aliases:Map<string,string>=new Map()){
 let depth=0,mode=''
 return text.replace(/\r\n?/g,'\n').split('\n').map(line=>{
   if(!depth&&!mode){
     const heading=line.match(/^(#{1,4})\s+(.*)$/)
     if(heading)line='\\'+['section','subsection','subsubsection','paragraph'][heading[1].length-1]+'{'+heading[2]+'}'
   }
   let result='',start=0
   for(const m of line.matchAll(markup)){
     const token=m[0],at=m.index!
     result+=line.slice(start,at)
     start=at+token.length
     let value=token
     if(token.startsWith('\\begin{'))depth++
     else if(token.startsWith('\\end{'))depth=Math.max(0,depth-1)
     else if(token==='\\['||token==='\\(')mode=token==='\\['?'\\]':'\\)'
     else if(token===mode)mode=''
     else if(!mode&&(token==='$'||token==='$$'))mode=token
     else if(token.startsWith('\\cite')||token.startsWith('\\nocite')){
       value=token.replace(citers,(_,op,keys:string)=>'\\'+(op==='nocite'?'nocite':'cite')+'{'+keysOf(keys).map(k=>aliases.get(k)||k).join(',')+'}')
     }else if(token==='%'){
       if(/\d/.test(line[at-1]||''))value='\\%'
       else return result+line.slice(at)
     }else if(!mode&&!depth){
       if(token==='&'||token==='#'||token==='_')value='\\'+token
       else if(token.startsWith('**'))value='\\textbf{'+token.slice(2,-2).replace(/(?<!\\)([&#_])/g,'\\$1')+'}'
     }
     result+=value
   }
   return result+line.slice(start)
 }).join('\n')
}
export function unescapeTex(text:string){
 return text.replace(/\\(textbackslash|textasciicircum|textasciitilde)\{\}|\\([{}#$%&_])/g,(_,macro,c)=>c||(macro==='textbackslash'?'\\':macro==='textasciicircum'?'^':'~'))
}
