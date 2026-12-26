import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync} from 'node:fs'
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
const page=await browser.newPage({viewport:{width:256,height:256}})
await page.setContent('<style>body{margin:0}svg{display:block;width:100%;height:100%}</style>'+readFileSync('public/mark.svg','utf8'))
const sizes=[16,24,32,48,64,128,256],pics=[],head=Buffer.alloc(6+16*sizes.length)
head[2]=1;head[4]=sizes.length
let at=head.length
for(const [i,size] of sizes.entries()){
 await page.setViewportSize({width:size,height:size})
 const pic=await page.screenshot({omitBackground:true})
 const offset=6+16*i
 head[offset]=head[offset+1]=size%256
 head[offset+4]=1;head[offset+6]=32
 head.writeUInt32LE(pic.length,offset+8)
 head.writeUInt32LE(at,offset+12)
 pics.push(pic)
 at+=pic.length
}
writeFileSync('../desktop/App.ico',Buffer.concat([head,...pics]))
}finally{await browser.close()}
