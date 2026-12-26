/** Compare Reader layouts against the same bundled sample with an offline bridge. */
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {withFixture} from '../pdf/local.mjs'

const suffix=process.argv.includes('--before')?'before':'after'
const quick=process.argv.includes('--quick')
process.env.PDF_SHOTS='1'
await withFixture(async({page,origin,run,wait,capture,browserErrors})=>{
  await page.route('**/Reader.tsx*',async route=>{
    const response=await route.fetch()
    const source=(await response.text()).replaceAll('https://papers.paperlume.invalid/','/mock-')
    await route.fulfill({response,body:source})
  })
  await page.route('**/mock-*.pdf',route=>route.fulfill({
    contentType:'application/pdf',body:readFileSync(new URL('../../web/public/sample.pdf',import.meta.url)),
  }))
  const button=name=>page.getByRole('button',{name,exact:true})
  const tab=name=>page.locator('.tools .tabs button').filter({hasText:name})
  const theme=value=>page.evaluate(v=>{document.documentElement.dataset.theme=v},value)
  const next=async()=>{
    await page.waitForTimeout(350)
    await run(()=>document.fonts.ready)
  }
  const captureView=async name=>{
    await next()
    await capture('reader-'+name+'-'+suffix)
  }
  const report=async (name)=>{
    const result=await run(()=>{
      const rect=sel=>document.querySelector(sel)?.getBoundingClientRect()
      const canvas=rect('.canvasArea'),sidebar=rect('.tools'),world=rect('.mm-stage')
      const panels=[...document.querySelectorAll('.readerTitle,.readerBar,.mm-head,.tools .tabs,.tools .bodyPane,.readingDock,.dockRow,.mm-side')]
      const overflowing=panels.filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>el.className)
      return {width:innerWidth,height:innerHeight,canvas:[canvas.width,canvas.height],
        sidebar:sidebar.width,world:world?[world.width,world.height]:null,overflowing}
    })
    console.log(name,JSON.stringify(result))
    if (suffix==='after') assert.deepEqual(result.overflowing,[])
  }
  await page.goto(origin+'test?visual')
  await wait(()=>document.querySelector('.readerBar .total')?.textContent.includes('3'))
  await theme('light')
  await captureView('home')
  await report('desktop')
  if (!quick) {
    await tab('目录').click()
    await captureView('toc')
    await tab('批注').click()
    await button('写批注').click()
    await page.getByRole('textbox',{name:'批注内容'}).fill('记录证据时保留限定词，避免把个展和一般展览混为一谈。')
    await captureView('notes')
    await tab('译文').click()
    for (const t of ['paper','dark']) { await theme(t); await captureView(t) }
    await theme('light')
    await button('翻译工具').click()
    await button('译文历史').click()
    await page.locator('.logs button').first().click()
    await captureView('translated')
    await button('返回精读路线').click()
  }
  await button('思维导图').click()
  await wait(()=>document.querySelectorAll('.mm-deep').length>=4)
  await captureView('mind')
  await report('mind')
  if (!quick) {
    for (const t of ['paper','dark']) { await theme(t); await captureView('mind-'+t) }
    await theme('light')
    await page.locator('.mm-node[data-id="s_1"] .mm-card').click()
    await captureView('detail')
    if (suffix==='after') {
      await button('放大导图').click()
      await button('导图缩略导航').click()
      await button('导图适应窗口').click()
    }
    await button('关闭节点详情').click()
  }
  await button('返回阅读').click()
  await run(()=>document.documentElement.dataset.motion='off')
  for (const [width,height] of [[920,670],[760,580]]) {
    await page.setViewportSize({width,height})
    await captureView('narrow-'+width)
    await report('narrow')
    await button('思维导图').click()
    await wait(()=>document.querySelectorAll('.mm-branch').length>=4)
    await captureView('mind-'+width)
    await report('narrow mind')
    if (suffix==='after') {
      const times=await run(()=>[...document.querySelectorAll('.mm-card,.mm-world,.mm-node,.readerTitle')].map(el=>getComputedStyle(el).transitionDuration))
      assert(times.every(t=>t.split(',').every(v=>parseFloat(v)<.001)))
    }
    await button('返回阅读').click()
  }
  assert(!browserErrors.length,JSON.stringify(browserErrors))
  assert(!(await run(()=>receipt.messages)).includes('translate'))
},{kind:'sample',harness:'../notes/harness.tsx',width:1426,height:930})
