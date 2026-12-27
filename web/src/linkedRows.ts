import {paragraphPairs,type Pair} from './paragraphPairs'

export interface ReadingRow extends Pair {
  indexes:number[]
  kind:'paragraph'|'group'|'page'|'table'
  label:string
  moved?:boolean
}
interface Block {text:string;start:number;end:number;key:string;table?:boolean;moved?:boolean}
const blocks=(s:string):Block[]=>s.replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/).map((text,i)=>({
  text,start:i,end:i+1,key:anchor(text.trim()),
}))
// Only explicit markers. In particular "Table 3 shows ..." is not a caption.
function anchor(value:string){
 const t=value.replace(/^[#*\s]+/,'')
 const caption=t.match(/^(Table|Fig(?:ure)?\.?|[表图圖])\s*([A-Z]?\d+(?:\.\d+)*)\s*[:：]/i)
 if(caption)return (/^(table|表)/i.test(caption[1])?'表 ':'图 ')+caption[2].toUpperCase()
 const heading=t.match(/^([A-Z](?:\.\d+)+|\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+(?=[A-Za-z\p{Script=Han}])/u)
 if(heading)return '§ '+heading[1]
 const ref=t.match(/^\[(\d+)\]\s+/)
 return ref?'['+ref[1]+']':''
}
function unique(list:Block[]){
 const found=new Map<string,number>()
 list.forEach(({key},i)=>{if(key)found.set(key,found.has(key)?-1:i)})
 return found
}
export function pipeTable(input:string):string[][]|undefined{
 const lines=input.trim().split('\n')
 if(lines.length<3||lines.length>128||lines.some(t=>!t.trim().startsWith('|')||!t.trim().endsWith('|')||t.includes('\\|')))return
 const rows=lines.map(t=>t.trim().slice(1,-1).split('|').map(c=>c.trim()))
 const n=rows[0].length
 if(n<2||n>24||!rows.every(r=>r.length===n)||!rows[1].every(s=>/^:?-{3,}:?$/.test(s)))return
 return [rows[0],...rows.slice(2)]
}
const values=(s:string)=>(s.match(/(?<![\w.])[+\-−]?\d+\.\d+(?!\w)/g)||[]).map(v=>v.replace('−','-'))
const range=(item:Block)=>Array.from({length:item.end-item.start},(_,i)=>item.start+i)
const joined=(group:Block[])=>group.map(t=>t.text).join('\n\n')
function merge(items:Block[],key:string):Block{
 return {key,start:items[0].start,end:items.at(-1)!.end,text:joined(items),table:true}
}

// A PDF table can be extracted as dozens of individual labels. Verify the
// entire multiset of signed decimal values, including repeated cells, as
// well as the unique caption. This says nothing about individual cell order.
function groupTables(left:Block[],right:Block[]){
 const known=unique(right),source=unique(left)
 for(let i=left.length-1;i>=1;i--){
   const key=left[i].key
   if(!key.startsWith('表 ')||source.get(key)!==i||(known.get(key)??-1)<1)continue
   const j=right.findIndex(t=>t.key===key)
   if(j<1||!pipeTable(right[j-1].text))continue
   const nums=values(right[j-1].text)
   if(nums.length<4||new Set(nums).size<3)continue
   const candidates:string[]=[]
   let a=i
   while(a>0&&i-a<96&&candidates.length<nums.length){
     const item=left[a-1]
     if(item.key||item.text.length>500&&!values(item.text).length)break
     candidates.push(...values(item.text));a--
   }
   if(candidates.sort().join('|')!==nums.sort().join('|'))continue
   // Include short column headers but never reach back through body prose.
   for(let k=0;k<10&&a>0;k++){
     const head=left[a-1]
     if(head.key||head.text.length>180||/[.?!。！？]$/.test(head.text)||values(head.text).length)break
     a--
   }
   left.splice(a,i-a+1,merge(left.slice(a,i+1),key))
   right.splice(j-1,2,merge(right.slice(j-1,j+1),key))
   i=a
 }
 // On two-column pages, a floating table may precede its section in
 // extraction order. Only move a verified table, and only when its translated
 // counterpart immediately follows an unambiguous numbered heading.
 const headings=unique(right)
 for(let j=1;j<right.length;j++){
   const t=right[j],key=right[j-1].key
   if(!t.table||!key.startsWith('§ ')||headings.get(key)!==j-1||(source.get(key)??-1)<0)continue
   const i=left.findIndex(u=>u.table&&u.key===t.key)
   const h=left.findIndex(u=>u.key===key)
   if(i<0||h<=i)continue
   const [moved]=left.splice(i,1)
   left.splice(h,0,{...moved,moved:true})
 }
}
function single(a:Block,b:Block){
 // A heading joined to a paragraph on just one side isn't a paragraph pair.
 if(a.key.startsWith('§ ')&&(a.text.length>110&&b.text.length<24||b.text.length>110&&a.text.length<24))return false
 return a.key===b.key&&(!/^\d+$/.test(a.text)||a.text===b.text)
}

// Between landmarks keep all unverified blocks together. Avoid interpolating
// boundaries for missing paragraphs, shifted headings or reversed references.
export function readingRows(input:string,output:string,full=true):ReadingRow[]{
 if(!input.trim())return []
 const left=blocks(input),right=blocks(output)
 const page:ReadingRow={indexes:left.map(t=>t.start),source:input,output,kind:'page',label:full?'整页对照':'选段对照'}
 if(!full||!output.trim()||Math.max(left.length,right.length)>360)return [page]
 const pairs=paragraphPairs(input,output)
 if(pairs.length&&pairs.every(p=>anchor(p.source)===anchor(p.output))){
    return pairs.map((p,i)=>({...p,indexes:[i],label:anchor(p.source),kind:'paragraph'}))
 }
 groupTables(left,right)
 const a=unique(left),b=unique(right)
 const keys=left.map((item,i)=>({i,j:b.get(item.key)??-1,item})).filter(({i,j,item})=>a.get(item.key)===i&&j>=0)
 // Discard both sides of a crossing. Sorting the prose would alter meaning.
 const boundaries=keys.filter(({i,j})=>keys.every(k=>(i-k.i)*(j-k.j)>=0))
 const rows:ReadingRow[]=[]
 function section(x:Block[],y:Block[]){
    if(!x.length&&!y.length)return
    if(!x.length||!y.length){invalid=true;return}
    const item=x[0],target=y[0]
    if(item.table&&target.table&&item.key===target.key){
       rows.push({indexes:range(item),source:item.text,output:target.text,kind:'table',label:item.key,moved:item.moved})
       x=x.slice(1);y=y.slice(1)
       if(!x.length&&!y.length)return
       if(!x.length||!y.length){invalid=true;return}
    }
    if(x.length===y.length&&x.every((t,i)=>!t.table&&!y[i].table&&single(t,y[i]))){
       for(let i=0;i<x.length;i++)rows.push({indexes:[x[i].start],source:x[i].text,output:y[i].text,kind:'paragraph',label:x[i].key})
       return
    }
    if(x.some(t=>t.table)||y.some(t=>t.table)){invalid=true;return}
    const label=x[0].key===y[0].key?x[0].key:''
    rows.push({indexes:x.flatMap(range),source:joined(x),output:joined(y),kind:'group',label})
 }
 let u=0,v=0,invalid=false
 for(const {i,j} of boundaries){
    section(left.slice(u,i),right.slice(v,j))
    u=i;v=j
 }
 section(left.slice(u),right.slice(v))
 if(invalid||!rows.length||rows.length===1&&rows[0].kind!=='table')return [page]
 return rows
}
