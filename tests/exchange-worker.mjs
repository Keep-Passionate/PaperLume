/**
 * Run from repository root with "node tests/exchange-worker.mjs".
 * Exercise the bundled module worker in a fresh, headless Edge, serving in-memory
 * Vite assets via Playwright routing. All non-test network requests are blocked.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from '../web/node_modules/vite/dist/node/index.js'
import { chromium } from '../web/node_modules/playwright-core/index.mjs'

const root = fileURLToPath(new URL('../web', import.meta.url))
const input = fileURLToPath(new URL('../web/src/exchange/client.ts', import.meta.url))
const pageTemplate = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
const { output } = await build({
  root,
  logLevel: 'error',
  build: {
    write: false,
    rollupOptions: { input, preserveEntrySignatures: 'strict', output: { entryFileNames: 'client.js' } },
  },
})
const assets = new Map(output.map(part => ['/' + part.fileName, part.type === 'chunk' ? part.code : part.source]))
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  const origin = 'https://paperlume.test'
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: pageTemplate.replace(/<script\b[^>]*><\/script>/g, ''),
    })
    if (!assets.has(url.pathname)) return route.abort()
    return route.fulfill({ contentType: 'text/javascript', body: assets.get(url.pathname) })
  })
  await page.goto(origin + '/')
  const result = await page.evaluate(async () => {
    const { parseInWorker, exportInWorker } = await import('/client.js')
    const records = Array.from({ length: 500 }, (_, i) => ({
      title: '语言处理示例 ' + i, abstract: 'Local reference. '.repeat(60),
      author: [{ family: 'Smith', given: 'Jane' }], keyword: 'A, B', issued: { 'date-parts': [[2024]] },
    }))
    const source = JSON.stringify(records)
    const frames = []
    let busy = true
    function tick(time) {
      frames.push(time)
      if (busy) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    const start = performance.now()
    const items = await parseInWorker(source, 'sample.json')
    const afterImport = performance.now()
    const bib = await exportInWorker('bib', items.map((e, i) => ({ ...e, id: 'p' + i })), [])
    const afterExport = performance.now()
    busy = false
    let error = ''
    try { await parseInWorker('{oops', 'sample.json') } catch (e) { error = e.message }
    const rdf = await parseInWorker('<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" ' +
      'xmlns:b="http://purl.org/net/biblio#" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      '<b:Article><dc:title>独立条目</dc:title></b:Article></rdf:RDF>', 'sample.rdf')
    return {
      input: records.length, count: items.length, exportedCount: bib.match(/^@misc\{/gm)?.length,
      first: items[0].title, rdf: rdf[0].title, error, frames: frames.length,
      importMs: Math.round(afterImport - start), exportMs: Math.round(afterExport - afterImport),
    }
  })
  assert.equal(result.input, result.count)
  assert.equal(result.input, result.exportedCount)
  assert.equal(result.first, '语言处理示例 0')
  assert.equal(result.rdf, '独立条目')
  assert.match(result.error, /JSON/)
  console.log({ engine: browser.version(), ...result })
} finally {
  await browser.close()
}
