/**
 * From the project root run node tests/network.mjs.
 * Uses the real Relations view, synthetic papers, an in-memory build and no network.
 */
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from '../web/node_modules/vite/dist/node/index.js'
import { chromium } from '../web/node_modules/playwright-core/index.mjs'

const root = fileURLToPath(new URL('../web', import.meta.url))
const demo = 'virtual:relations-check'
const { output } = await build({
  root, logLevel: 'error',
  plugins: [{
    name: 'relations-check',
    resolveId(name) { if (name === demo) return name },
    load(name) {
      if (name === demo) return [
        "import {createElement as h, useState} from 'react'",
        "import {createRoot} from 'react-dom/client'",
        "import Relations from '/src/Relations'",
        "import {Reading} from '/src/catalog'",
        "import '/src/app.css'",
        "import '/src/themes.css'",
        "function Demo(){",
        " const [focus,set]=useState('p0')",
        " return h(Reading.Provider,{value:{catalog:window.catalog}},",
        "   h(Relations,{papers:window.papers,focus,set,open:(p,page)=>{window.chosen=p.id;window.jump=page}}))",
        "}",
        "createRoot(document.getElementById('root')).render(h(Demo))",
      ].join('\n')
    },
  }],
  build: { write: false, rollupOptions: { input: demo, output: { entryFileNames: 'test.js' } } },
})
const assets = new Map(output.map(part => ['/' + part.fileName, part.type === 'chunk' ? part.code : part.source]))
const styles = [...assets.keys()].filter(name => name.endsWith('.css')).map(name => '<link href="'+name+'" rel="stylesheet">').join('')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errors = [], external = []
const origin = 'https://paperlume.test'

async function setup(count, kind, width=1050, height=805) {
  const page = await browser.newPage({ viewport:{width,height}, reducedMotion:'reduce' })
  page.setDefaultTimeout(4500)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) { external.push(url.origin); return route.abort() }
    if (url.pathname === '/') return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!DOCTYPE html><meta charset="utf-8">'+styles+'<style>#root{display:flex;flex-direction:column}</style><div id="root"></div><script type="module" src="/test.js"></script>',
    })
    if (!assets.has(url.pathname)) return route.abort()
    return route.fulfill({contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript',body:assets.get(url.pathname)})
  })
  await page.addInitScript(({count,kind})=>{
    document.addEventListener('DOMContentLoaded',()=>document.documentElement.dataset.theme='light')
    const item={authors:'A. B.',venue:'Journal',year:'2026',tags:[],collections:[],abstract:'',deletedAt:'',pages:3}
    window.papers=Array.from({length:count},(_,i)=>({...item,id:'p'+i,title:'测试文章 '+i+' 较长的中英文字段 title',hasPdf:i!==2}))
    window.catalog=Object.fromEntries(window.papers.map((p,i)=>[p.id,{code:'Topic '+(i+1),rank:i+1}]))
    const edges=[]
    const notes={}
    const cite=(i,j)=>edges.push({from:'p'+i,to:'p'+j,kind:'cite',origin:'verified',basis:'sample'})
    if(kind==='ordinary'){
      for(let i=0;i<count-1;i++)cite(i,i+1)
      for(let i=0;i<16;i++)edges.push({from:'p'+i,to:'p'+(i+2),kind:'compare',origin:'curated',basis:'pair'})
      edges.push({from:'p1',to:'p20',kind:'cite',origin:'candidate',basis:'pending'})
      notes.p0={'研究问题':'会议论文集，第 2 页；PDF 第 3 页表 1 显示结果。','方法与证据单元':'会议第 1 页','对照基线':'第 4 页超过论文长度','数据与指标':'第 1 页和第 2 页的结果','成本与局限':'页码 1，表 2'}
      notes.p2={'研究问题':'第 1 页缺少附件'}
    }else if(kind==='review'){
      const titles=['Predicting Which Query to Use for Efficient Evidence Retrieval','Training Query Rewriters with Local Evidence','Methods for Selecting Supporting Sentences','Routing Questions Between Sparse and Dense Retrieval']
      const names=['Atlas','Iris','Orbit','Stride','Flora','Branch','Pine','Lumen','Weave','Horizon','Bridge','Index','Echo','Ember','Logica','Ridge','Tide','Peak','Maple','River','Origin']
      window.papers.forEach((p,i)=>{
        p.title=titles[i%4]
        p.venue=['SIGIR','ACL','NAACL','CIKM'][i%4]
        p.pages=12
        p.hasPdf=true
        window.catalog[p.id].code=names[i]
        window.catalog[p.id].provenance='演示文献'
        notes[p.id]={
          '研究问题':'第 '+(i+1)+' 页讨论如何在多种改写之间选择，比较不同检索器能否找回足够的支持证据。',
          '方法与证据单元':'第 3 页图 1 展示从原始问题到句子筛选的流程，同一问题下比较候选答案的证据覆盖率。',
          '对照基线':'第 5 页表 1 对照原始问句、随机改写与可学习的打分器。',
          '数据与指标':'第 6 页表 2 记录检索召回率与下游问答表现。',
          '成本与局限':'仅在公开评测集上验证。第 7 页给出参数和运行时间。'
        }
      })
      for(const [i,j] of [[0,1],[3,0],[3,1],[3,5],[4,5],[2,5],[7,5],[8,5],[9,1],[10,1],[11,1],[8,1],[12,4],[9,6],[15,6],[17,5],[12,19],[10,8],[14,8],[9,2]]){
        cite(i,j)
        Object.assign(edges.at(-1),{page:i%8+3,quote:titles[j%4],basis:'参考文献 ['+(i+1)+'] 中的作者、论文题名与收录条目一致。'})
      }
      for(const [i,j] of [[0,2],[0,3],[0,4],[2,3],[5,6],[2,14],[4,11],[13,19],[2,9],[6,16],[5,20],[18,13],[12,7],[13,4],[18,20],[10,19]]){
        edges.push({from:'p'+i,to:'p'+j,kind:'compare',origin:'curated',basis:'同一任务下比较检索分数与答案证据覆盖率。'})
      }
    }else if(kind==='large'){
      for(let i=0;i<36;i++)for(let j=i+1;j<36;j++)cite(i,j)
      for(let i=36;i<count;i++)cite(i,i-1)
    }
    window.chrome=window.chrome||{}
    let deliver
    window.chrome.webview={
      addEventListener(name,fn){deliver=fn},
      postMessage({id,op,args}){
        const result=op==='getSetting'?({'graph.edges':JSON.stringify(edges),'graph.criteria':JSON.stringify(notes)})[args.key]||'':''
        setTimeout(()=>deliver({data:{id,result}}))
      },
    }
  },{count,kind})
  await page.goto(origin+'/')
  await page.locator('.central').waitFor()
  const button=name=>page.getByRole('button',{name,exact:true})
  const map=button('全库图谱')
  if(kind==='ordinary'){
    await button('横向对照').click()
    await page.locator('.matrix').waitFor()
    assert.equal(await page.locator('button.matrixPage').count(),2)
    await page.locator('.matrixPage').first().click()
    assert.deepEqual(await page.evaluate(()=>[window.chosen,window.jump]),['p0',3])
    await page.locator('.matrixPage').last().click()
    assert.deepEqual(await page.evaluate(()=>[window.chosen,window.jump]),['p0',1])
    await button('选择论文').click()
    await page.locator('dialog .selectPapers button').nth(3).click()
    await button('更新对照组').click()
    assert.equal(await page.locator('.articleHeader').count(),3)
  }
  await map.evaluate(button=>button.addEventListener('click',()=>{
    const start=performance.now()
    const observer=new MutationObserver(()=>{
      if(document.querySelector('.netNode')){
        window.mountedMs=performance.now()-start
        observer.disconnect()
      }
    })
    observer.observe(document.getElementById('root'),{childList:true,subtree:true})
  },{once:true}))
  await map.click()
  await page.locator('.netNode').first().waitFor()
  console.log(kind, 'click to SVG nodes in DOM:',Math.round(await page.evaluate(()=>window.mountedMs)),'ms (excludes paint and I/O)')
  return {page,button,map}
}

async function checkBounds(page){
  const issues=await page.evaluate(()=>{
    const box=document.querySelector('.netPlane').getBoundingClientRect()
    const labels=[...document.querySelectorAll('.netNode text')].map(e=>e.getBoundingClientRect())
    const intersect=(a,b)=>a.right>b.left&&a.bottom>b.top&&a.left<b.right&&a.top<b.bottom
    const outside=labels.filter(r=>r.left<box.left||r.top<box.top||r.right>box.right||r.bottom>box.bottom).length
    const overlaps=labels.filter(r=>labels.some(s=>r!==s&&intersect(r,s))).length
    const header=document.querySelector('.netStrip')
    return {outside,overlaps,overflow:header.scrollWidth>header.clientWidth+1}
  })
  if(issues.outside||issues.overlaps)console.log(await page.evaluate(()=>{
      const rect=document.querySelector('.netPlane').getBoundingClientRect()
      return {theme:document.documentElement.dataset.theme,plane:[rect.width,rect.height],offset:document.querySelector('.netPlane svg>g').getAttribute('transform'),labels:[...document.querySelectorAll('.netNode text')].map(e=>e.getBoundingClientRect()).map(r=>[Math.trunc(r.left-rect.left),Math.trunc(r.bottom-rect.top)])}
  }))
  assert.deepEqual(issues,{outside:0,overlaps:0,overflow:false})
}

try {
  if(process.argv.includes('--screens')){
    await mkdir('work/screens',{recursive:true})
    const review=await setup(21,'review',1180,865)
    const {page,button}=review
    for(const [theme,width,height] of [['light',1180,865],['dark',1040,660],['paper',720,535]]){
      await page.setViewportSize({width,height})
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
      for(const [key,name] of [['cite','纵向引用'],['compare','横向对照'],['network','全库图谱']]){
        await button(name).click()
        await page.mouse.move(10,10)
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
        await page.screenshot({path:'work/screens/review-'+theme+'-'+key+'.png'})
      }
    }
    await page.close()
  }
  const {page,button,map}=await setup(21,'ordinary')
  assert.equal(await page.locator('.netNode').count(),21)
  assert.equal(await page.locator('.netEdge.cite').count(),20)
  assert.equal(await page.locator('.netEdge.compare').count(),16)
  assert.equal(await page.locator('.networkMap').evaluate(e=>getComputedStyle(e).animationName),'none')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.evaluate(()=>document.documentElement.dataset.motion='off')
  assert.equal(await page.locator('.netNode.current .netRing').evaluate(e=>getComputedStyle(e).animationName),'none')
  const positions=()=>page.locator('.netNode').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform')))
  const initial=await positions()
  await button('仅看当前关联').click()
  assert.equal(await page.locator('.netEdge').count(),2)
  assert.deepEqual(await positions(),initial)
  await button('仅看当前关联').click()
  assert.equal(await page.locator('.netEdge').count(),36)
  await page.locator('.netCompare').click()
  assert.equal(await page.locator('.netEdge.compare').count(),0)
  assert.deepEqual(await positions(),initial)
  await page.locator('[data-paper="p1"] text').click()
  assert.equal(await page.locator('.netNode.current').getAttribute('data-paper'),'p1')
  assert.deepEqual(await positions(),initial)
  await button('打开论文').click()
  assert.equal(await page.evaluate(()=>window.chosen),'p1')
  await page.locator('[data-paper="p2"]').press('Enter')
  await button('查看题录').click()
  assert.equal(await page.evaluate(()=>window.chosen),'p2')
  await button('追踪引用').click()
  assert.match(await page.locator('.central').innerText(),/Topic 3/)
  await map.click()
  await page.locator('.netNode').first().waitFor()
  assert.deepEqual(await positions(),initial)
  const camera=()=>page.locator('.netPlane svg > g').getAttribute('transform')
  const home=await camera()
  const bounds=await page.locator('.netPlane').boundingBox()
  await page.mouse.move(bounds.x+11,bounds.y+10)
  await page.mouse.down()
  await page.mouse.move(bounds.x+90,bounds.y+70,{steps:6})
  await page.mouse.up()
  assert.notEqual(await camera(),home)
  await page.mouse.wheel(0,-110)
  await page.waitForFunction(()=>document.querySelector('.netZoom button:not(.icon)').textContent!=='100%')
  await button('图谱全览').click()
  assert.equal(await camera(),home)
  for(const [theme,width,height] of [['light',1200,780],['paper',720,430],['dark',850,510]]){
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
    await page.setViewportSize({width,height})
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    await checkBounds(page)
  }
  await page.close()

  const single=await setup(1,'empty',720,430)
  assert.equal(await single.page.locator('.netNode').count(),1)
  assert.equal(await single.page.locator('.netEdge').count(),0)
  await checkBounds(single.page)
  await single.page.close()

  const large=await setup(2400,'large',720,430)
  assert.equal(await large.page.locator('.netNode').count(),48)
  assert.equal(await large.page.locator('.netEdge').count(),180)
  await checkBounds(large.page)
  await large.button('下一页图谱').click()
  await large.page.locator('.netNode').first().waitFor()
  assert.match(await large.page.locator('.netPages').innerText(),/2\s*\/\s*50/)
  await large.button('上一页图谱').click()
  await large.page.locator('.netNode').first().waitFor()
  assert.match(await large.page.locator('.netPages').innerText(),/^1\s*\/\s*50/)
  await large.page.locator('[data-paper="p0"]').press('Enter')
  await large.button('纵向引用').click()
  const nextCitations=large.button('下一组引用的前序文献')
  await nextCitations.waitFor()
  const previous=await large.page.locator('.lane.before .node b').allTextContents()
  await nextCitations.click()
  const following=await large.page.locator('.lane.before .node b').allTextContents()
  assert.ok(previous.length&&following.length&&previous.every(t=>!following.includes(t)))
  await large.button('上一组引用的前序文献').click()
  assert.deepEqual(await large.page.locator('.lane.before .node b').allTextContents(),previous)
  await large.page.close()
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('PASS',browser.version())
} finally {
  if (errors.length)console.error(errors)
  await browser.close()
}
