import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const here=fileURLToPath(new URL('.',import.meta.url))
const web=path.resolve(here,'../../web')
const require=createRequire(path.join(web,'package.json'))
const {createServer}=await import(pathToFileURL(require.resolve('vite')))
const {chromium}=require('playwright-core')
export async function withFixture(test,{kind='fixture',range=false,harness='harness.tsx',width=930,height=770}={}) {
const fixture=kind==='sample'?readFileSync(path.join(web,'public','sample.pdf')):execFileSync('python',[path.join(here,kind+'.py')],{maxBuffer:128*1024*1024})
const entry=path.join(web,'src','test-reader.tsx').replaceAll('\\','/')
const markup='<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body,#root{height:100%;margin:0}body{background:#eef1f7}#root{display:flex}</style><div id="root"></div><script type="module" src="/src/test-reader.tsx"></script>'
const server=await createServer({
  root:web, configFile:false, logLevel:'error', esbuild:{jsx:'automatic'},
  cacheDir:path.join(here,'.cache','vite'), server:{host:'127.0.0.1',port:0,hmr:false,watch:null},
  // Avoid rebuilding the dependency cache when the lazily imported mind map opens.
  optimizeDeps:{noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','lucide-react','pdfjs-dist','saxes']},
  plugins:[{
    name:'local-fixture',
    resolveId(id){ if(id==='/src/test-reader.tsx') return entry },
    load(id){ if(id===entry) return readFileSync(path.join(here,harness),'utf-8') },
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        const url=new URL(req.url,'http://localhost/')
        if (url.pathname==='/test') {
          res.writeHead(200,{'Content-Type':'text/html; charset=UTF-8'}); res.end(markup)
        } else if (url.pathname.endsWith('.pdf')) {
          const bytes=url.pathname==='/fixture.pdf'?fixture:Buffer.from('Invalid PDF')
          const bounds=range && req.headers.range?.match(/^bytes=(\d+)-(\d+)$/)
          const headers={'Content-Type':'application/pdf','Cache-Control':'no-store'}
          if (range) headers['Accept-Ranges']='bytes'
          if (bounds) {
            const begin=Number(bounds[1]),end=Math.min(Number(bounds[2]),bytes.length-1)
            res.writeHead(206,{...headers,'Content-Range':'bytes '+begin+'-'+end+'/'+bytes.length,'Content-Length':end-begin+1})
            res.end(bytes.subarray(begin,end+1))
          } else {
            res.writeHead(200,{...headers,'Content-Length':bytes.length})
            res.end(bytes)
          }
        } else if (url.pathname.startsWith('/pdfjs/')) {
          req.url=req.url.replace('/pdfjs/','/node_modules/pdfjs-dist/')
          next()
        } else next()
      })
    },
  }],
})
await server.listen()
const origin=server.resolvedUrls.local[0]
let browser
try {
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-first-run']})
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1.25})
  page.setDefaultTimeout(6000)
  const browserErrors=[]
  page.on('pageerror',error=>browserErrors.push(error.stack||String(error)))
  page.on('console',msg=>{if (msg.type()==='error') console.warn('Browser:',msg.text())})
  page.on('requestfailed',req=>{if (!/ERR_ABORTED/.test(req.failure()?.errorText||'')) console.warn(req.url(),req.failure())})
  const run=fn=>page.evaluate(fn)
  const wait=fn=>page.waitForFunction(fn)
  const ready=n=>page.locator('[data-page="'+n+'"] canvas').waitFor()
  const go=async n=>{ await page.evaluate(n=>window.handle.current.goTo(n),n); await ready(n) }
  const state=()=>run(()=>window.state)
  const capture=async name=>{
    if (process.env.PDF_SHOTS) {
      mkdirSync(path.join(here,'.cache'),{recursive:true})
      await page.screenshot({path:path.join(here,'.cache',name+'.png')})
    }
  }
  await test({page,origin,run,wait,ready,go,state,capture,browserErrors,bytes:fixture.length})
} finally {
  await browser?.close()
  await server.close()
}
}
