/** Exercise the library, authoring and reader layouts with fictional bibliographic records in a fresh debug profile. */
import { launch } from './desktop-test.mjs'
import { strict as assert } from 'node:assert'
process.env.PAPERLUME_TEST_PROFILE='gallery-'+Date.now()
const {pg,shots,finish}=await launch('gallery')
pg.setDefaultTimeout(13000)
const wait=async()=>pg.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))))
const snap=async name=>{await wait();await shots(name)}
const button=name=>pg.getByRole('button',{name,exact:true}).first()
const entries=[
 ['The Shape of a Question: How Readers Navigate a Digital Archive','Mira Xu; Ellis Lane','2025','Archive Studies',['信息组织','文献检索']],
 ['Mapping the Quiet Hours: Attention and Place in University Libraries','Sen Lin; Ella Yu','2025','Library Studies',['阅读环境','注意力']],
 ['Ink and Memory: Reading Notes Across a Century of Field Journals','Kai Bai; Nina Park','2024','Field Notes',['阅读笔记','记忆']],
 ['From a Margin to a Map: Visual Layers for Annotated Text','Iris Lee; Hana Finch','2024','Design Studies',['可视化','文献标注']],
 ['An Atlas of Open Collections and Their Readers','Leo Morgan','2023','Open Archives',['开放获取']],
 ['Paths Through Text: Following a Footnote Back to Its Source','Rui Han; Andrew Finch','2022','Library Studies',['引用追踪']],
 ['Light on Paper: A Study of Contrast and Type','Noah Park','2021','Design Studies',['字体设计']]
]
try{
 await snap('welcome')
 await pg.evaluate(async rows=>{
   let count=0
   function invoke(op,args={}){
     const id='gallery'+(++count)
     return new Promise((resolve,reject)=>{
       const host=window.chrome.webview
       function receive({data}) {
         if(data.id!==id)return
         host.removeEventListener('message',receive)
         if(data.error)reject(Error(data.error));else resolve(data.result)
       }
       host.addEventListener('message',receive)
       host.postMessage({id,op,args})
     })
   }
   const groups=['本周精读','文献综述','阅读与认知','信息可视化']
   for(const [i,name] of groups.entries())await invoke('collection',{name,color:['#da9b4f','#5ba2aa','#927fcb','#7193d6'][i]})
   for(let i=rows.length-1;i>=0;i--){
     const [title,authors,year,venue,tags]=rows[i]
     const {id}=await invoke('addEntry',{entry:{title,authors,year,venue,tags,collections:[groups[(i+1)%4]]}})
     await invoke('update',{id,patch:{starred:i===1||i===3,status:i===2?'read':'unread'}})
   }
   const {results:[{id}]}=await invoke('sample')
   await invoke('update',{id,patch:{title:'Reading Across Sources: A Guide to Multi-Hop Evidence',authors:'PaperLume',year:'2026',venue:'Reading Guide',tags:['阅读指南','证据链'],collections:[groups[0]],starred:true}})
   await invoke('setting',{key:'graph.catalog',value:JSON.stringify({[id]:{code:'阅读示例',rank:1,url:'',edition:'',provenance:'应用内示例',focus:[],jumps:[],headline:'沿着证据，读懂一篇论文',subtitle:'从标出第一段原文开始'}})})
 },entries)
 await pg.reload()
 await pg.locator('.paper').first().waitFor()
 assert.equal(await pg.locator('.paper').count(),entries.length+1)
 await pg.mouse.move(120,20)
 await snap('library')
 await button('切换至素白').click()
 await pg.waitForTimeout(550)
 await pg.mouse.move(120,20)
 await snap('paper')
 await pg.locator('.rowPeek').first().click()
 await pg.locator('.peek[open]').waitFor()
 await snap('peek')
 await button('关闭速览').click()
 await button('切换至曜黑').click()
 await pg.waitForTimeout(550)
 await pg.mouse.move(120,20)
 await button('卡片视图').click()
 await pg.locator('.cards').first().waitFor()
 await snap('cards')
 await button('列表视图').click()
 await pg.locator('.writerNav').click()
 await pg.locator('.briefFields').waitFor()
 await pg.getByLabel('暂定题目').fill('From a Margin to a Map')
 await pg.getByLabel('目标会议').fill('ACL')
 await pg.locator('.briefFields textarea').nth(0).fill('读者在跨文献阅读时，哪些类型的批注有助于追溯证据？')
 await pg.locator('.briefFields textarea').nth(1).fill('以摘录为起点，对照仅保留正文和保留页码与来源链接两种阅读方式。')
 await pg.locator('.briefFields textarea').nth(2).fill('已设计两种阅读任务，尚未招募参与者。')
 await pg.locator('.briefFields textarea').nth(3).fill('仅讨论证据定位，不对阅读理解效果作出结论。')
 await button('顶会参考').click()
 await pg.waitForTimeout(350)
 await snap('writing')
 await pg.locator('.sidebar .nav').first().click()
 await pg.locator('.paper').first().waitFor()
 await pg.locator('.paper').first().click()
 await pg.locator('.pl-sheet canvas').first().waitFor()
 await pg.locator('.pl-text [data-run]').filter({hasText:'An answer'}).first().dblclick()
 await pg.locator('.bubble').waitFor()
 await pg.locator('.bubble .palette button').first().click()
 await pg.getByRole('button',{name:/^批注/}).first().click()
 await pg.locator('.pl-note').first().waitFor()
 await pg.mouse.move(120,20)
 await pg.locator('.toast').waitFor({state:'detached'})
 await snap('read')
 await button('思维导图').click()
 await pg.locator('.mm-stage').waitFor()
 await snap('tree')
 console.log('Gallery checks passed')
} catch(e){await shots('fail').catch(()=>{});throw e} finally{await finish()}
