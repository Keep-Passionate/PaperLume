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
let finish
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

  assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).result.protocolVersion,'2025-06-18')
  proc.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  assert.equal((await rpc('tools/list')).result.tools.length,24)
  assert.equal((await rpc('tools/call',{name:'paperlume_project',arguments:{}})).error.code,-32602)
  assert.equal((await call('projects')).active,project)
  const summary=await call('handoff',{project,area:'project'})
  assert.equal(summary.project.id,project)
  assert.equal(summary.items.length+summary.drafts.length,0)
  assert.equal(summary.last,null)
  assert.equal(summary.next,null)
  await call('handoff',{project,area:'source'},false)
  await call('projects',{action:'setting'},false)
  const many='本机的协作稿。'.repeat(11000)
  const offline=await call('material',{project,ticket:'offline',title:'批量往返',kind:'note',body:many})
  assert.equal((await call('record',{project,id:offline.id})).body,many)
  assert.deepEqual(await call('resources',{project}),[])
  const app=await launch('workspace')
  finish=app.finish
  const {pg}=app
  await pg.evaluate(()=>{window.labChanges=0;window.chrome.webview.addEventListener('message',e=>{if(e.data.evt==='workspaceChanged')window.labChanges++})})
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
  assert.equal((await call('records',{project})).length,2)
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
  const paper=await call('import',{project,ticket:'paper',code:'Atlas',title:'A Sample Study',summary:'样例导读',brief:{question:'怎样复核？',why:'先读图注',caution:'内容需核实',revision:0},url:'https://example.org/paper'})
  assert.equal((await call('search',{project,paper:paper.paper})).items[0].guide.code,'Atlas')
  assert.equal((await call('overview',{project})).project.papers,1)
  const q={project,paper:paper.paper,revision:1,question:'谁来判断？',why:'先看标注条件',caution:'需核实',ticket:'update-reading'}
  assert.equal((await call('brief',q)).briefRevision,2)
  assert.equal((await call('search',{project,query:'标注条件'})).items[0].brief.question,q.question)
  await call('brief',{...q,ticket:'wrong-revision'},false)
  await call('brief',{...q,ticket:'no-page',revision:2,page:1},false)
  await pg.waitForFunction(()=>window.labChanges>=6)
  const page=await call('find',{project,query:'后续段落',area:'writing'})
  assert.equal(page.items[0].section,section)
  assert.equal(page.items[0].revision,2)
  await call('open',{project,link:'file:///example.pdf'},false)
  await call('open',{project,link:'paperlume://zotero'},false)
  await call('open',{project,link:'paperlume://paper/'+paper.paper+'?page=1'},false)
  const nav=await call('open',{project,link:page.items[0].link})
  assert.equal(nav.status,'queued')
  await pg.waitForFunction(()=>document.querySelector('textarea.deskText')?.value.includes('后续段落'))
  const shared=await call('open',{project,link:'paperlume://record/'+task.id})
  assert.equal(shared.status,'queued')
  await pg.locator('dialog.labSheet[open] .labProse').first().waitFor()
  console.log('MCP find, draft and record links verified')
  console.log('Received live updates',await pg.evaluate(()=>window.labChanges))
  await finish()
  finish=undefined
  assert.equal((await call('record',{project,id:offline.id})).body,many)
  assert.equal((await call('drafts',{project})).length,1)
  const done=once(proc,'exit')
  proc.stdin.end()
  assert.equal((await done)[0],0)
  console.log('MCP and local handoff passed')
}finally{
  if(proc.exitCode===null)proc.kill()
  if(finish)await finish()
}
