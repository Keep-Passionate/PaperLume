// One idle KaTeX worker at most. Never give a worker to the next view while
// it still has a document request in flight.
let spare:Worker|undefined,retire=0
const create=()=>new Worker(new URL('./preview.worker.ts',import.meta.url),{type:'module'})
export function checkout(){
 const worker=spare||create()
 spare=undefined
 clearTimeout(retire)
 return worker
}
export function park(worker:Worker){
 clearTimeout(retire)
 if(spare&&spare!==worker)spare.terminate()
 spare=worker
 worker.onmessage=null
 worker.onerror=()=>{if(spare===worker){worker.terminate();spare=undefined}}
 retire=window.setTimeout(()=>{spare?.terminate();spare=undefined},35000)
}
export function preheat(){
 if(!spare)park(create())
}
