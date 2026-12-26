export type Span={change:'same'|'add'|'remove';text:string}
const tokenize=(s:string)=>s.match(/\\[A-Za-z]+(?:\{[^{}\n]{1,110}\})?|\p{Script=Han}|[\p{Script=Latin}\p{Script=Greek}\p{M}\p{N}_]+|\s+|./gu)||[]

// Keep the comparison bounded. Long chapters get common prefix and suffix
// highlighting, while shorter passages also use a word-level common sequence.
export function wordDiff(original:string,replacement:string):Span[]{
 const before=tokenize(original),after=tokenize(replacement)
 const out:Span[]=[]
 function emit(change:Span['change'],text:string){
   if(!text)return
   const prior=out.at(-1)
   if(prior?.change===change)prior.text+=text
   else out.push({change,text})
 }
 let i=0,j=0,n=before.length,m=after.length
 while(i<n&&j<m&&before[i]===after[j]){i++;j++}
 emit('same',before.slice(0,i).join(''))
 while(n>i&&m>j&&before[n-1]===after[m-1]){n--;m--}
 const rows=n-i+1,cols=m-j+1
 if(rows*cols<=180000&&n>i&&m>j){
   const v=new Uint16Array(rows*cols)
   const index=(x:number,y:number)=>(x-start)*cols+y-start
   const start=i
   for(let x=n-1;x>=i;x--){
     for(let y=m-1;y>=j;y--){
       const k=index(x,y)
       v[k]=before[x]===after[y]?1+v[k+cols+1]:Math.max(v[k+1],v[k+cols])
     }
   }
   while(i<n&&j<m){
     const k=index(i,j)
     if(before[i]===after[j]){emit('same',before[i++]);j++}
     else if(v[k+cols]>=v[k+1])emit('remove',before[i++])
     else emit('add',after[j++])
   }
 }
 emit('remove',before.slice(i,n).join(''))
 emit('add',after.slice(j,m).join(''))
 emit('same',after.slice(m).join(''))
 return out
}
