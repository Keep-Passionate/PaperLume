/** Render the app's own vector mark at native Windows icon sizes. */
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync} from 'node:fs'
const mark=readFileSync('public/mark.svg','utf8')
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
 const page=await browser.newPage({deviceScaleFactor:1})
 await page.setContent('<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>'+mark)
 const sizes=[16,20,24,32,40,48,64,96,128,256]
 const header=Buffer.alloc(6+16*sizes.length),entries=[]
 header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4)
 let offset=header.length
 for(const [index,n] of sizes.entries()){
   await page.setViewportSize({width:n,height:n})
   const image=await page.screenshot({omitBackground:true,type:'png'})
   if(image.readUInt32BE(16)!==n||image.readUInt32BE(20)!==n)throw Error('Unexpected icon size')
   const i=6+16*index
   header[i]=n%256;header[i+1]=n%256
   header.writeUInt16LE(1,i+4);header.writeUInt16LE(32,i+6)
   header.writeUInt32LE(image.length,i+8);header.writeUInt32LE(offset,i+12)
   entries.push(image)
   offset+=image.length
 }
 writeFileSync('../desktop/App.ico',Buffer.concat([header,...entries]))
 console.log('Windows app icon',sizes.length,'sizes,',offset,'bytes')
}finally{await browser.close()}
