import {launch} from './desktop-test.mjs'
import {installation,invoke} from '../tools/paperlume.mjs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
const profile=process.env.PAPERLUME_TEST_PROFILE='desk-'+Date.now()
const target=installation(profile)
const project='atlas'
const cold=performance.now()
const seed=await invoke(target,'project',{project,title:'星图测试',create:true},true)
assert(seed.ok,seed.error)
console.log('Offline write (ms)',Math.round(performance.now()-cold))
const {pg,finish}=await launch('workspace')
const env={...process.env}
delete env.OPENAI_API_KEY
const proc=spawn(process.execPath,['../tools/paperlume.mjs','--debug',profile,'--mcp'],{env,windowsHide:true,stdio:['pipe','pipe','ignore']})
const receiver=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
let id=0
async function rpc(method,params={}){
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method,id:++id,params})+'\n')
  const r=JSON.parse((await receiver.next()).value)
  assert.equal(r.id,id)
  return r
}
const call=async(op,args={},ok=true)=>{
  const {result}=await rpc('tools/call',{name:'paperlume_'+op,arguments:args})
  assert.equal(result.isError,!ok,ok?result.content[0].text:'Write should have been rejected')
  return ok?JSON.parse(result.content[0].text):result.content[0].text
}
try{
  await pg.evaluate(()=>{window.labChanges=0;window.chrome.webview.addEventListener('message',e=>{if(e.data.evt==='workspaceChanged')window.labChanges++})})
  assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).result.protocolVersion,'2025-06-18')
  proc.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  assert.equal((await rpc('tools/list')).result.tools.length,16)
  assert.equal((await rpc('tools/call',{name:'paperlume_project',arguments:{}})).error.code,-32602)
  assert.equal((await call('projects')).active,project)
  await call('projects',{action:'setting'},false)
  const ms=[]
  for(let k=0;k<26;k++){
    const at=performance.now()
    assert.equal((await call('overview',{project})).project.title,'星图测试')
    ms.push(performance.now()-at)
  }
  ms.sort((a,b)=>a-b)
  console.log('MCP overview median / p95 ms',ms[13].toFixed(1),ms[24].toFixed(1))
  assert.equal(await pg.evaluate(()=>window.labChanges),0)
  const note={project,ticket:'one',title:'First 论文素材',kind:'note',body:'研究笔记'}
  const first=await call('material',note)
  assert.equal((await call('material',{ticket:'one',project,title:note.title,body:note.body,kind:note.kind})).id,first.id)
  assert.equal((await call('records',{project})).length,1)
  assert.equal((await call('record',{project,id:first.id})).author,'codex')
  await call('material',{...note,ticket:'not-allowed',action:'project'},false)
  await call('material',{...note,ticket:'hidden',body:'sk-'+'x'.repeat(50)},false)
  await call('material',{...note,body:'changed'},false)
  const draft=await call('write',{project,ticket:'draft1',mode:'create',title:'联合写作',text:'理想边界',heading:'动机'})
  const {draft:d,revision,section}=draft
  const append={project,ticket:'append1',mode:'append',draft:d,revision,section,text:'后续段落'}
  assert.equal((await call('write',append)).revision,2)
  await call('write',{...append,ticket:'stale'},false)
  assert.equal((await call('draft',{project,draft:d,section})).text,'理想边界\n\n后续段落')
  const task=await call('material',{...note,kind:'question',ticket:'question'})
  await call('material',{...note,kind:'answer',parent:task.id,ticket:'reply'})
  assert.equal((await call('record',{project,id:task.id})).state,'done')
  assert.equal((await call('records',{project,parent:task.id})).length,2)
  assert.equal((await call('drafts',{project})).length,1)
  const paper=await call('import',{project,ticket:'paper',code:'Atlas',title:'A Sample Study',summary:'样例导读',url:'https://example.org/paper'})
  assert.equal((await call('search',{project,paper:paper.paper})).items[0].guide.code,'Atlas')
  assert.equal((await call('overview',{project})).project.papers,1)
  await pg.waitForFunction(()=>window.labChanges>=6)
  console.log('Received live updates',await pg.evaluate(()=>window.labChanges))
  const done=once(proc,'exit')
  proc.stdin.end()
  assert.equal((await done)[0],0)
  console.log('MCP and local handoff passed')
}finally{
  if(proc.exitCode===null)proc.kill()
  await finish()
}
