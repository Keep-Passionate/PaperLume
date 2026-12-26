export interface Pair {source:string;output:string}
function clean(s:string){return s.replace(/\r\n?/g,'\n').trim()}

// This is positional reading assistance. No guessed merge or split when
// a translation has collapsed two blocks or changed the page order.
export function paragraphPairs(input:string,out:string):Pair[]{
 const blocks=clean(input).split(/\n[ \t]*\n+/).map(t=>t.trim())
 if(blocks.length<2||blocks.length>150||blocks.some(t=>!t))return []
 const text=clean(out)
 let translated=text.split(/\n[ \t]*\n+/)
 if(translated.length!==blocks.length&&translated.length===1)translated=text.split(/\n/)
 if(translated.length!==blocks.length)return []
 const rows:Pair[]=[]
 for(let i=0;i<blocks.length;i++){
    const source=blocks[i],output=translated[i].trim()
    if(!output)return []
    // Page and section numbers are useful anchors for spotting a shifted pair.
    const start=source.match(/^(?:\[(\d+)\]|(\d+(?:\.\d+)*))[.\s、)]/)?.[0]
    const digits=(t:string)=>t.match(/\d+(?:[.]\d+)*/)?.[0]
    if(start&&digits(source)!==digits(output))return []
    if(/^\d+$/.test(source)&&source!==output)return []
    rows.push({source,output})
 }
 return rows
}
export function paragraphAt(pairs:Pair[],selection:string){
 const match=selection.trim().replace(/\s+/g,' ')
 if(match.length<5)return -1
 let found=-1
 for(let i=0;i<pairs.length;i++){
   if(!pairs[i].source.replace(/\s+/g,' ').includes(match))continue
   if(found>=0)return -1
   found=i
 }
 return found
}

// PDF diagrams can expose dozens of separate labels. Fold dense groups of
// short fragments visually only. Their offsets and the cached text stay intact.
export function readingBands(pairs:Pair[]){
 const sections:{start:number;end:number;fold:boolean}[]=[]
 let pending=0
 const fragment=(text:string)=>text.length<=28&&!/[。！？；!?]|[a-z]{2}[.;]$/iu.test(text)&&
   !/^(?:(?:fig(?:ure)?[.]?|table|algorithm|section|appendix)\s*\d|[图表]\s*\d|abstract$|introduction$|references$|摘要$|参考文献$|\d+[.]\d+\.?\s+[A-Za-z])/i.test(text)
 for(let i=0;i<pairs.length;){
    let end=i,tiny=0
    while(end<pairs.length&&fragment(pairs[end].source)){
       if(pairs[end].source.length<=16)tiny++
       end++
    }
    if(end-i>=6&&tiny>=(end-i)*.55){
       if(pending<i)sections.push({start:pending,end:i,fold:false})
       sections.push({start:i,end,fold:true})
       pending=end
    }
    i=end+1
 }
 if(pending<pairs.length)sections.push({start:pending,end:pairs.length,fold:false})
 return sections
}
