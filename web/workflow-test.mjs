// Run in a new hidden debug profile with the bundled, synthetic PDF.
import {launch} from './desktop-test.mjs'
import {spawn} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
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

const root=resolve('..'),app=resolve(root,'desktop/bin/Debug/net10.0-windows/win-x64/PaperLume.exe')
const lib=resolve(root,'work/test-activation.bib')
writeFileSync(lib,'@inproceedings{example, title={A Synthetic Retrieval Question}, author={Example, A.}, year=2025}')
process.env.PAPERLUME_TEST_PROFILE='open'+Date.now()
const env={...process.env,PAPERLUME_TEST_HIDDEN:'1',DOTNET_ROOT:resolve(root,'work/dotnet')}
delete env.OPENAI_API_KEY
const {pg,finish,shots}=await launch('activation',[resolve('public/sample.pdf')])
pg.setDefaultTimeout(13500)
const send=async payload=>new Promise((res,rej)=>{
 const p=spawn(app,[payload],{cwd:root,env,windowsHide:true,stdio:'ignore'})
 p.on('exit',c=>c?rej(Error('forward failed')):res())
 setTimeout(()=>{if(p.exitCode===null){p.kill();rej(Error('forward timeout'))}},6500).unref()
})
const b=s=>pg.getByRole('button',{name:s,exact:true}).first()
try{
 await pg.locator('.pl-text [data-run]').first().waitFor()
 const papers=(await rpc(pg,'library')).papers
 assert.equal(papers.length,1)
 const article=papers[0]
 console.log('initial file ok',article.pages)
 await send('paperlume://paper/'+article.id+'?page=2')
 await pg.waitForFunction(()=>document.querySelector('.pageNo')?.value==='2')
 console.log('same file page link ok')
 await send('paperlume://writing')
 await pg.locator('.briefFields').waitFor()
 await pg.getByLabel('暂定题目').fill('IPC routing check')
 await send(resolve('public/sample.pdf'))
 await pg.locator('.pl-text [data-run]').first().waitFor()
 assert.equal((await rpc(pg,'library')).papers.length,1)
 await pg.locator('.pl-text [data-run]').filter({hasText:'An answer'}).first().dblclick({timeout:2300}).catch(async()=>{await pg.locator('.pl-text [data-run]').first().dblclick()})
 await b('摘录到写作台').click()
 await pg.locator('.sourcePanel .wsExcerpt').first().waitFor()
 assert.equal(await pg.getByLabel('暂定题目').inputValue(),'IPC routing check')
 console.log('existing-window PDF dedup, extract, draft retained')
 await send('paperlume://library')
 await pg.locator('.shelf .paper').first().waitFor()
 await send(lib)
 await pg.locator('dialog').filter({hasText:'A Synthetic Retrieval Question'}).waitFor()
 await pg.keyboard.press('Escape')
 console.log('Bibliography preview verified')
 await send('paperlume://paper/not-a-real-id')
 await pg.waitForTimeout(350)
 assert.equal((await rpc(pg,'library')).papers.length,1)
 console.log('invalid deep link ignored')
}catch(e){console.error(e.message.slice(0,320));await shots('fail');process.exitCode=1}finally{await finish()}
