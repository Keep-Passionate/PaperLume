// Dispatch immediately when idle. While SQLite is busy, keep just the newest
// pending lookup. A change of term also invalidates replies and error notices.
export function latestLookup<T>(lookup:(term:string)=>Promise<T>){
 type Job={term:string;result:(data:T)=>void;error:(err:unknown)=>void}
 let current:Job|undefined, pending:Job|undefined, busy=false
 async function run(job:Job){
   busy=true
   try{
     const rows=await lookup(job.term)
     if(current===job)job.result(rows)
   }catch(e){
     if(current===job)job.error(e)
   }finally{
     busy=false
     const next=pending
     pending=undefined
     if(next)void run(next)
     else if(current===job)current=undefined
   }
 }
 return (term:string,result:Job['result'],error:Job['error'])=>{
   const job={term,result,error}
   current=job
   if(busy)pending=job
   else void run(job)
   return ()=>{
     if(current===job)current=undefined
     if(pending===job)pending=undefined
   }
 }
}
