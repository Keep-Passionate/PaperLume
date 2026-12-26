// Rebuild only when changing the procedural drawing. Uses a local copy of
// Edge, no remote art, web site, user library or project names.
import {chromium} from 'playwright-core'
import ts from 'typescript'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'

const js=ts.transpileModule(readFileSync(new URL('./atlas-source.ts',import.meta.url),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}
}).outputText
const destination=new URL('./public/atlas/',import.meta.url)
mkdirSync(destination,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-gpu']})
try{
 const page=await browser.newPage()
 await page.addScriptTag({content:js})
 for(const style of ['orbit','ridge','prism','tide'])for(const light of [false,true]){
    const data=await page.evaluate(async({style,light})=>{
      const canvas=render(style,light)
      const bytes=await canvas.convertToBlob({type:'image/webp',quality:.945})
      return new Promise(resolve=>{
       const reader=new FileReader()
       reader.onload=()=>resolve(reader.result)
       reader.readAsDataURL(bytes)
      })
    },{style,light})
    if(!data.startsWith('data:image/webp;base64,'))throw Error('WebP encoder missing')
    const name=style+(light?'-light':'-dark')+'.webp'
    const image=Buffer.from(data.split(',')[1],'base64')
    writeFileSync(new URL(name,destination),image)
    console.log(name,image.byteLength)
 }
}finally{await browser.close()}
