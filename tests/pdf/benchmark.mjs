/** Manual diagnostics. Run node tests/pdf/benchmark.mjs [--dense] [--range]. */
import assert from 'node:assert/strict'
import {withFixture} from './local.mjs'

const range=process.argv.includes('--range')
const kind=process.argv.includes('--dense')?'stress':'fixture'
await withFixture(async ({page,origin,run,wait,ready,go,browserErrors,bytes})=>{
  page.setDefaultTimeout(24000)
  await page.goto(origin+'test')
  await ready(1)
  await wait(()=>window.state.ready)
  const summary=await run(async ()=>{
    const frames=()=>new Promise(requestAnimationFrame)
    const delay=ms=>new Promise(r=>setTimeout(r,ms))
    const data={reopen:[],ahead:[],jumps:[],back:[],zoom:[],peakLongTask:0}
    const observer=new PerformanceObserver(list=>{
      for (const e of list.getEntries()) data.peakLongTask=Math.max(data.peakLongTask,Math.round(e.duration))
    })
    observer.observe({type:'longtask'})
    const waitFor=async cb=>{
      const start=performance.now()
      while (!cb()) {
        if (performance.now()-start>18000) throw Error('Timeout: '+String(cb))
        await frames()
      }
    }
    const sample=async (target,action,check,pause=100)=>{
      const start=performance.now()
      action()
      await frames()
      await waitFor(check)
      // Canvas exists by this frame; wait one additional animation frame.
      await frames()
      data[target].push(Math.round(performance.now()-start))
      await delay(pause)
    }
    const frame=n=>document.querySelector('[data-page="'+n+'"] canvas')
    const navigate=async(target,n,pause)=>sample(target,()=>window.handle.current.goTo(n),
      ()=>window.state.page===n && frame(n),pause)
    for (let i=0;i<3;i++) {
      const old=frame(1)
      await sample('reopen',()=>window.reopen(v=>v+1),()=>frame(1) && frame(1)!==old,180)
    }
    for (let n=2;n<=11;n++) await navigate('ahead',n)
    for (let n=10;n>=6;n--) await navigate('back',n)
    for (const n of [40,80,36,62,58,3,75,95,17,54]) await navigate('jumps',n,70)
    for (const factor of [1.2,1.4,1,1.3,.8,1.5]) {
      await sample('zoom',()=>window.setZoom(factor),()=>Math.abs(window.state.zoom-factor)<.001)
    }
    await delay(200)
    const sizes={sheets:document.querySelectorAll('.pl-sheet').length,spans:document.querySelectorAll('.pl-text span').length}
    const start=performance.now()
    window.handle.current.search('fixed sample')
    await waitFor(()=>window.state.search?.done===false || window.state.search?.total>0 || performance.now()-start>200)
    await waitFor(()=>window.state.search.done)
    data.search={ms:Math.round(performance.now()-start),matches:window.state.search.total}
    await delay(100)
    observer.disconnect()
    return {...data,...sizes,errors:window.state.errors}
  })
  console.log(JSON.stringify({kind,range,bytes,summary}))
  assert.deepEqual(browserErrors,[])
  assert.deepEqual(summary.errors,[])
  assert.equal(summary.search.matches,kind==='fixture'?0:11000)
  assert(summary.sheets<=5)
},{kind,range})
