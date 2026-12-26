/**
 * From the project root run node tests/network.mjs.
 * Uses the real Relations view, synthetic papers, an in-memory build and no network.
 */
import assert from 'node:assert/strict'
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
        "   h(Relations,{papers:window.papers,focus,set,open:p=>window.chosen=p.id}))",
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
    const cite=(i,j)=>edges.push({from:'p'+i,to:'p'+j,kind:'cite',origin:'verified',basis:'sample'})
    if(kind==='ordinary'){
      for(let i=0;i<count-1;i++)cite(i,i+1)
      for(let i=0;i<16;i++)edges.push({from:'p'+i,to:'p'+(i+2),kind:'compare',origin:'curated',basis:'pair'})
      edges.push({from:'p1',to:'p20',kind:'cite',origin:'candidate',basis:'pending'})
    }else if(kind==='large'){
      for(let i=0;i<36;i++)for(let j=i+1;j<36;j++)cite(i,j)
      for(let i=36;i<count;i++)cite(i,i-1)
    }
    window.chrome=window.chrome||{}
    let deliver
    window.chrome.webview={
      addEventListener(name,fn){deliver=fn},
      postMessage({id,op,args}){
        const result=op==='getSetting'&&args.key==='graph.edges'?JSON.stringify(edges):''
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
  const {page,button,map}=await setup(21,'ordinary')
  assert.equal(await page.locator('.netNode').count(),21)
  assert.equal(await page.locator('.netEdge.cite').count(),20)
  assert.equal(await page.locator('.netEdge.compare').count(),16)
  assert.equal(await page.locator('.networkMap').evaluate(e=>getComputedStyle(e).animationName),'none')
  const positions=()=>page.locator('.netNode').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform')))
  const initial=await positions()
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
  await large.page.close()
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('PASS',browser.version())
} finally {
  if (errors.length)console.error(errors)
  await browser.close()
}
