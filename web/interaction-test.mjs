// Isolated desktop smoke test. No model, private repository or personal library.
import {launch} from './desktop-test.mjs'
import assert from 'node:assert/strict'
const rpc=(pg,op,args={})=>pg.evaluate(({op,args})=>new Promise((resolve,reject)=>{
  const api=window.chrome.webview,id='probe'+crypto.randomUUID()
  const fn=e=>{const res=e.data
   if(res.id!==id)return
   api.removeEventListener('message',fn)
   if(res.error)reject(Error(res.error));else resolve(res.result)
  }
  api.addEventListener('message',fn);api.postMessage({id,op,args})
 }),{op,args})


process.env.PAPERLUME_TEST_PROFILE='design'+Date.now()
const {pg,finish,shots}=await launch('appearance-test')
const button=name=>pg.getByRole('button',{name,exact:true}).first()
const first=selector=>pg.locator(selector).first()
const errors=[]
pg.on('pageerror',e=>errors.push(e.name))
const waitTheme=theme=>pg.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
const settle=async()=>pg.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))))
try{
 assert.equal((await rpc(pg,'info')).keyAvailable,false)
 await rpc(pg,'collection',{name:'Test shelf',color:'#786652'})
 await rpc(pg,'addEntry',{entry:{title:'Test Paper on Reading',year:'2025',authors:'Example',tags:['Task'],collections:[]}})
 await rpc(pg,'sample')
 await pg.reload()
 await first('.paper').waitFor()
 await pg.waitForFunction(()=>document.documentElement.dataset.startup)
 await settle()
 assert.equal(await pg.locator('.paper').count(),2)
 const before=(await rpc(pg,'library')).papers.map(p=>[p.page,p.openedAt])
 await first('.paper').press('Space')
 await first('.peek[open]').waitFor()
 const title=await first('.peek h2').innerText()
 await pg.keyboard.press('ArrowRight')
 assert.notEqual(await first('.peek h2').innerText(),title)
 await pg.keyboard.press('Escape')
 assert.deepEqual((await rpc(pg,'library')).papers.map(p=>[p.page,p.openedAt]),before)
 await first('.paper').dragTo(first('.folder'))
 await first('.toast').filter({hasText:'Test shelf'}).waitFor()
 assert.equal((await rpc(pg,'library')).papers.filter(p=>p.collections.includes('Test shelf')).length,1)
 await button('切换至素白').click()
 await waitTheme('light');await settle()
 await pg.reload()
 await first('.paper').waitFor()
 await pg.waitForFunction(()=>document.documentElement.dataset.startup)
 await settle()
 await waitTheme('light')
 await pg.emulateMedia({reducedMotion:'reduce'})
 await button('切换至曜黑').click();await waitTheme('dark')
 await pg.waitForTimeout(100)
 assert(await pg.evaluate(async()=>{
   const canvas=document.querySelector('.flowArt canvas')
   const a=canvas.toDataURL()
   await new Promise(r=>setTimeout(r,280))
   return a===canvas.toDataURL()
 }))
 await pg.emulateMedia({reducedMotion:'no-preference'})
 // Exercise the gesture boundary without actually moving the hidden test window.
 const actions=await pg.evaluate(()=>{
   const actions=[]
   const host=window.chrome.webview
   const original=host.postMessage
   host.postMessage=function(message){
     if(message.op==='window'){
       actions.push(message.args.action)
       // Resolve through a harmless read instead of moving a native window.
       return original.call(host,{...message,op:'getSetting',args:{key:'view'}})
     }else return original.call(host,message)
   }
   try{
     for(const target of ['.topbar .space','.topbar input','.themeSwitch','.brand']){
       const el=document.querySelector(target)
       const emit=(type,x)=>el.dispatchEvent(new PointerEvent(type,{screenX:x,screenY:10,buttons:1,isPrimary:true,pointerId:1,bubbles:true}))
       emit('pointerdown',10);emit('pointermove',11);emit('pointermove',30);emit('pointermove',45);emit('pointerup',45)
       el.dispatchEvent(new MouseEvent('dblclick',{button:0,bubbles:true}))
     }
     return actions
   }finally{host.postMessage=original}
 })
 assert.deepEqual(actions,['move','max','move','max'])
 // Resize repeatedly while the animation runs.
 // The timed round trip catches WebView messages blocked by decorative layout.
 for(const view of ['卡片视图','列表视图']){
   for(const [width,height] of [[920,600],[1224,760],[1426,932]]){
     await pg.setViewportSize({width,height})
     await pg.waitForTimeout(230)
     assert(await pg.evaluate(()=>[...document.querySelectorAll('.topbar,.libraryTools,.shelf')].every(e=>e.scrollWidth<=e.clientWidth+2)))
   }
   await button(view).click()
 }
 assert.equal(await first('.paper button').evaluate(el=>getComputedStyle(el).getPropertyValue('-webkit-app-region')),'none')
 const ms=await pg.evaluate(async()=>{
   const t=performance.now()
   document.querySelector('.writerNav').click()
   while(!document.querySelector('.briefFields')?.clientWidth){
     if(performance.now()-t>8000)throw Error('Writer not ready')
     await new Promise(requestAnimationFrame)
   }
   return Math.round(performance.now()-t)
 })
 const now=performance.now()
 await rpc(pg,'getSetting',{key:'view'})
 const elapsed=performance.now()-now
 console.log('First writer open after resizing (ms)',ms,'local IPC (ms)',Math.round(elapsed))
 assert(elapsed<1500,'Native message queue stalled after resizing')
 await pg.locator('.briefRoute nav button').nth(2).click()
 assert.equal(await pg.evaluate(()=>document.activeElement.getAttribute('aria-label')),'已有证据')
 await first('.sidebar .nav').click()
 await first('.banner .primary').click()
 await first('.pageTrail').waitFor()
 const initial=await first('.pageNo').inputValue()
 const rect=await first('.pageTrail').boundingBox()
 const pages=Number(await first('.pageTrail').getAttribute('aria-valuemax'))
 assert(pages>=2)
 await pg.mouse.move(rect.x+rect.width*1.5/pages,rect.y+3)
 await first('.trailSheet canvas').waitFor()
 assert.equal(await first('.pageNo').inputValue(),initial)
 await pg.mouse.down();await pg.mouse.up()
 await pg.waitForFunction(()=>document.querySelector('.pageNo').value==='2')
 await first('.pageTrail').focus();await pg.keyboard.press('Home')
 await pg.waitForFunction(()=>document.querySelector('.pageNo').value==='1')
 assert.deepEqual(errors,[])
 console.log('PASS appearance, preview, collection drop, responsiveness, writing and PDF trail')
}catch(e){console.error(e.stack.slice(0,340));await shots('fail');process.exitCode=1}
finally{await finish()}
