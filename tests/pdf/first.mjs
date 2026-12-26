/** Diagnose the PDF subsystem only, with no desktop IPC or Playwright click waits. */
import assert from 'node:assert/strict'
import { withFixture } from './local.mjs'

const checkRelease=process.argv.includes('--release')
const kind='sample'
await withFixture(async({page,origin,run,wait,browserErrors})=>{
  let requests=0
  page.on('request',req=>{ if(req.url().endsWith('/fixture.pdf')) requests++ })
  const load=async()=>{
    await page.goto(origin+'test')
    await wait(()=>!!window.openFixture)
  }
  await load()
  const open=()=>run(()=>window.openFixture())
  const cold=await open()
  await page.waitForTimeout(250)
  await load()
  const before=requests
  const warmTime=await run(async()=>{
    const start=performance.now()
    await window.warmPdf()
    return Math.round(performance.now()-start)
  })
  assert.equal(requests,before)
  const samples=[]
  for(let i=0;i<6;i++) {
    samples.push(await open())
    await page.waitForTimeout(220)
  }
  await run(()=>window.releaseFixture())
  assert.ok(await run(()=>window.verifyPaintTransfer()))
  await page.waitForTimeout(700)
  const workers=page.workers()
  assert.equal(workers.length,1)
  if (checkRelease) {
    await new Promise((resolve,reject)=>{
      const t=setTimeout(()=>reject(Error('Worker retirement timeout')),49000)
      workers[0].once('close',()=>{clearTimeout(t);resolve()})
    })
    assert.equal(page.workers().length,0)
  }
  console.log(JSON.stringify({cold,warmTime,samples,workersAfterRelease:checkRelease?page.workers().length:'skipped',browserErrors}))
  assert.deepEqual(browserErrors,[])
},{kind,harness:'first.tsx',width:840,height:800})
