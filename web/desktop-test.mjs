import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {resolve} from 'node:path'
import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {performance} from 'node:perf_hooks'
import net from 'node:net'
const sleep=t=>new Promise(r=>setTimeout(r,t))
const root=resolve('..'), dir=resolve(root,'work/screens')
mkdirSync(dir,{recursive:true})
export async function launch(stage='debug',args=[]){
 const exe=resolve(root,'desktop/bin/Debug/net10.0-windows/win-x64/PaperLume.exe')
 const gate=net.createServer()
 await new Promise(r=>gate.listen(0,'127.0.0.1',r))
 const port=gate.address().port
 gate.close()
 const env={PAPERLUME_TEST_HIDDEN:'1',...process.env,PAPERLUME_TEST_PORT:String(port)}
 if(existsSync(resolve(root,'work/dotnet/dotnet.exe')))env.DOTNET_ROOT=resolve(root,'work/dotnet')
 delete env.OPENAI_API_KEY
 const at=performance.now()
 const proc=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:'ignore'})
 const url='http://127.0.0.1:'+port
 let browser,pg
 const shots=async name=>await pg.screenshot({path:resolve(dir,stage+'-'+name+'.png'),timeout:10000})
 async function finish(){
   await browser?.close().catch(()=>{})
   if(proc.exitCode===null)proc.kill()
 }
 try{
   for(let i=0;i<150;i++){
     if(proc.exitCode!==null)throw Error('exit '+proc.exitCode)
     const tabs=await fetch(url+'/json/list').then(r=>r.json()).catch(()=>[])
     if(tabs.find(t=>t.url.includes('paperlume.invalid'))){break}
     await sleep(100)
   }
   browser=await chromium.connectOverCDP(url,{timeout:5000})
   pg=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('paperlume.invalid'))
   for(let i=0;!pg&&i<60;i++){await sleep(80);pg=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('paperlume.invalid'))}
   if(!pg)throw Error('no page')
   pg.setDefaultTimeout(6500)
   pg.on('requestfailed',r=>console.log('fail',r.url(),r.failure()));pg.on('response',r=>{if(r.status()!==200||r.url().includes('.pdf'))console.log('response',r.url(),r.status())});pg.on('pageerror',e=>console.error('page error',e.message))
   pg.on('console',m=>{if(['warning','error'].includes(m.type())) console.error(m.type(),m.text().slice(0,240),m.location().url?.split('/').pop())})
   await pg.locator('.shell').waitFor()
   await pg.waitForFunction(()=>document.documentElement.dataset.startup)
   console.log('Window init to library (ms)',await pg.evaluate(()=>document.documentElement.dataset.startup))
   console.log('ready',Math.round(performance.now()-at),await pg.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]))
   return {pg,shots,finish,proc,browser}
 }catch(e){if(pg)await shots('error').catch(()=>{});await finish();throw e}
}
if(process.argv[1]?.endsWith('desktop-test.mjs')){
 process.env.PAPERLUME_TEST_PROFILE='smoke-'+Date.now()
 const {pg,shots,finish}=await launch('desktop')
 try{
   await pg.waitForTimeout(550);await shots('library')
   const btn=pg.getByRole('button',{name:'打开示例论文'})
   const at=performance.now()
   if(await btn.count())await btn.click()
   else await pg.locator('.paper').first().click()
   await pg.locator('.pl-text [data-run]').first().waitFor()
   console.log('open to text',Math.round(performance.now()-at))
   await pg.waitForTimeout(450);await shots('reader')
   await pg.locator('.pl-text [data-run]').filter({hasText:'An answer'}).first().dblclick()
   await pg.locator('.bubble').waitFor()
   await shots('selection')
   await pg.locator('.bubble .palette button').first().click()
   await pg.getByRole('button',{name:/^批注/}).first().click()
   await pg.waitForTimeout(400);await shots('notes')
   await pg.keyboard.press('Control+f')
   const field=pg.locator('.finder input')
   await field.pressSequentially('exhib',{delay:10})
   await field.fill('notinthepaper123')
   await field.fill('exhibition')
   await pg.waitForFunction(()=>document.querySelector('.finder span')?.textContent==='1 / 12')
   await shots('search')
   console.log('matches',await pg.locator('.finder span').innerText())
   await pg.locator('.back').click()
   await pg.waitForTimeout(300);await shots('library2')
 }catch(e){console.error(e.message);await shots('failed');process.exitCode=1}
 finally{await finish()}
}
