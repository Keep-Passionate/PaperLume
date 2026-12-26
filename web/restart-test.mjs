/** Close before the draft debounce fires and verify both draft and saved note on disk. */
import {launch} from './desktop-test.mjs'
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
process.env.PAPERLUME_TEST_PROFILE='draft-'+Date.now()
const value='Insight: inspect the primary source. 阅读草稿一'
for(let run=0;run<3;run++){
 const {pg,shots,proc,finish}=await launch('restart')
 const btn=s=>pg.getByRole('button',{name:s,exact:true}).first()
 try{
   if(!run) await btn('打开示例论文').click()
   else await pg.locator('.paper').first().click()
   await pg.locator('.pl-sheet canvas').first().waitFor()
   const edit=pg.getByLabel('批注内容',{exact:true})
   if(!run){
     await btn('批注').click()
     await btn('写批注').click()
     await edit.fill(value)
   }else if(run===1){
     await pg.waitForFunction(()=>document.querySelector('[aria-label="批注内容"]')||document.querySelector('.draft-list button'))
     if(!await edit.count())await pg.locator('.draft-list button').first().click()
     assert.equal(await edit.inputValue(),value)
     await btn('保存').click()
   }else{
     await pg.getByRole('button',{name:/^批注/}).first().click()
     await pg.locator('.reader .extract').first().waitFor()
     assert.equal(await pg.locator('.reader .extract').count(),1)
     assert.ok((await pg.locator('.reader .extract').innerText()).includes(value))
     assert.equal(await pg.locator('.draft-list button,.draft-badge').count(),0)
     await pg.locator('.back').click()
     await pg.locator('.paper').first().waitFor()
   }
   const t=performance.now()
   const end=once(proc,'exit',{signal:AbortSignal.timeout(6500)})
   await pg.locator('.win:visible [aria-label="关闭"]').click().catch(()=>{})
   const [code]=await end
   assert.equal(code,0)
   console.log('Graceful close',run,Math.round(performance.now()-t),'ms')
 }catch(e){await shots('error').catch(()=>{});throw e}
 finally { await finish() }
}
console.log('SQLite restart roundtrip passed')
