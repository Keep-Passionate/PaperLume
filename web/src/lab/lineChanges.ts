export type DiffRow={before:number;after:number;text:string}
export type Segment=DiffRow|{hidden:number}

// Number from one on either side. Zero means the line isn't on that side.
// Unique-line anchors keep large files out of a quadratic comparison matrix.
export function lineChanges(original:string,latest:string){
 const before=original?original.split('\n'):[],after=latest?latest.split('\n'):[]
 const rows:DiffRow[]=[]
 let budget=300000
 function compare(a:number,b:number,m:number,n:number,depth:number){
   const match=()=>rows.push({before:a+1,after:++b,text:before[a++]})
   const drop=()=>rows.push({before:a+1,after:0,text:before[a++]})
   const insert=()=>rows.push({before:0,after:b+1,text:after[b++]})
   while(a<m&&b<n&&before[a]===after[b])match()
   let suffix=0
   while(a<m&&b<n&&before[m-1]===after[n-1]){suffix++;m--;n--}
   const size=(m-a+1)*(n-b+1)
   if(a<m&&b<n&&size<=budget){
     budget-=size
     const w=n-b+1,start=a,offset=b
     const table=new Uint16Array(size)
     const addr=(x:number,y:number)=>(x-start)*w+y-offset
     for(let x=m-1;x>=a;x--)for(let y=n-1;y>=b;y--){
       const k=addr(x,y)
       table[k]=before[x]===after[y]?1+table[k+w+1]:Math.max(table[k+1],table[k+w])
     }
     while(a<m&&b<n){
       const k=addr(a,b)
       if(before[a]===after[b])match()
       else if(table[k+w]>=table[k+1])drop()
       else insert()
     }
   }else if(a<m&&b<n&&depth<10){
     const index=(lines:string[],from:number,to:number)=>{
       const entries=new Map<string,number>()
       for(let j=from;j<to;j++){
         const line=lines[j]
         if(line.trim())entries.set(line,entries.has(line)?-1:j)
       }
       return entries
     }
     const left=index(before,a,m),right=index(after,b,n)
     let best=Infinity,x=-1,y=-1
     for(const [text,i] of left){
       const j=right.get(text)??-1
       if(i<0||j<0)continue
       const distance=Math.abs((i-a)/(m-a)-.5)+Math.abs((j-b)/(n-b)-.5)
       if(distance<best){best=distance;x=i;y=j}
     }
     if(x>=0){
       compare(a,b,x,y,depth+1)
       a=x;b=y;match()
       compare(a,b,m,n,depth+1);a=m;b=n
     }
   }
   while(a<m)drop()
   while(b<n)insert()
   while(suffix-->0)match()
 }
 compare(0,0,before.length,after.length,0)
 return rows
}

export function contextRows(lines:DiffRow[],radius=3):Segment[]{
 const keep:Segment[]=[]
 for(let i=0;i<lines.length;){
   if(!lines[i].before||!lines[i].after){keep.push(lines[i++]);continue}
   let j=i+1
   while(j<lines.length&&lines[j].before&&lines[j].after)j++
   const left=i===0?i:Math.min(i+radius,j)
   const right=j===lines.length?j:Math.max(left,j-radius)
   if(right-left<3)keep.push(...lines.slice(i,j))
   else keep.push(...lines.slice(i,left),{hidden:right-left},...lines.slice(right,j))
   i=j
 }
 return keep
}
