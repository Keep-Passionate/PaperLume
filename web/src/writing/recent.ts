import {call} from '../bridge'

type Resume={id:string;content:string;revision:number}
let pending:Promise<Resume[]>|undefined
let opened=false
const read=()=>call<Resume[]>('resumeDraft')

// The desktop enforces a single writer per profile. This is a one-time, local
// snapshot for the first transition only. Subsequent loads always hit SQLite.
export function prepareRecentDraft(){
 if(pending||opened)return
 const job=read()
 pending=job
 void job.catch(()=>{if(pending===job)pending=undefined})
}
export async function takeRecentDraft(){
 opened=true
 const job=pending
 pending=undefined
 const rows=await (job?job.catch(read):read())
 return rows[0]
}
