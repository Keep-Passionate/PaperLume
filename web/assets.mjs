import { cpSync, existsSync } from 'node:fs'
for(const dir of ['cmaps','standard_fonts','wasm','iccs']) {
 const p='node_modules/pdfjs-dist/'+dir
 if (existsSync(p)) cpSync(p,'dist/pdfjs/'+dir,{recursive:true})
}
