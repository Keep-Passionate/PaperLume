import type {Section} from '../writing/document'

export type Role='cmd'|'math'|'key'|'missing'|'label'|'comment'|'env'
export type Hit={mode:'paper'|'reference';key:string}
export type Token={from:number;to:number;role:Role;hit?:Hit}
const syntax=/\\(cite[pt]?|nocite|ref|eqref|pageref|label|begin|end)\{([^{}\n]{1,1000})\}|\\(?:[A-Za-z@]+\*?|.)|\d%|%[^\n]*|\$\$?/g

// Token positions use the original textarea's UTF-16 offsets. Edits and
// exports always use its raw value. Stop before building an unbounded number
// of live browser ranges on very dense equation sheets.
export function tokenize(text:string,known:ReadonlyMap<string,unknown>,limit=600,base=0){
 const tokens:Token[]=[]
 let math='',start=0
 const push=(from:number,to:number,role:Role,hit?:Hit)=>{
    if(to>from&&tokens.length<limit)tokens.push({from:base+from,to:base+to,role,hit})
 }
 for(const m of text.matchAll(syntax)){
    if(tokens.length>=limit)break
    const [raw,op,keys]=m,i=m.index!,end=i+raw.length
    if(raw[0]==='%'){
       if(math)push(start,i,'math')
       push(i,end,'comment')
       start=end
       continue
    }
    if(raw===math){push(start,end,'math');math='';continue}
    if(op){
       if(math)push(start,i,'math')
       const at=i+op.length+2
       push(i,at,'cmd')
       if(op==='begin'||op==='end')push(at,end-1,'env')
       else if(op==='label')push(at,end-1,'label')
       else{
          const paper=op.endsWith('cite')||op.startsWith('cite')
          for(const key of keys.matchAll(/[^,\s]+/g)){
             const from=at+key.index!
             push(from,from+key[0].length,paper?(known.has(key[0])?'key':'missing'):'label',
                {mode:paper?'paper':'reference',key:key[0]})
          }
       }
       push(end-1,end,'cmd')
       start=end
       continue
    }
    if(math)continue
    if(raw[0]==='$'||raw==='\\('||raw==='\\['){
       start=i
       math=raw==='\\('? '\\)':raw==='\\['?'\\]':raw
    }else if(raw[0]==='\\')push(i,end,'cmd')
 }
 if(math)push(start,text.length,'math')
 return tokens
}

export function sectionTokens(text:string,pos:number,known:ReadonlyMap<string,unknown>){
 if(text.length<=40000)return tokenize(text,known)
 const left=Math.max(0,pos-12400)
 const start=text.lastIndexOf('\n',left)+1
 const from=left-start>2200?left:start
 const end=Math.min(text.length,pos+12400)
 return tokenize(text.slice(from,end),known,600,from)
}

export function labelLocation(sections:Section[],key:string){
 let location:{id:string;line:number}|undefined
 for(const s of sections){
   if(!s.text.includes('\\label{'+key+'}'))continue
   for(const m of s.text.matchAll(/\\label\{([^{}\n]+)\}|\\.|\d%|%[^\n]*/g)){
     if(m[1]!==key)continue
     if(location)return 'duplicate' as const
     location={id:s.id,line:s.text.slice(0,m.index).split('\n').length}
   }
 }
 return location
}
