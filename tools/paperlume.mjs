#!/usr/bin/env node
// Local stdio only. No HTTP listener, shell, polling or remote account.
import {spawn} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {readFile,writeFile,rename,unlink} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {createConnection} from 'node:net'
import {resolve,basename,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {instructions,tools,valid} from './desk-schema.mjs'

const dir=dirname(fileURLToPath(import.meta.url))
const boxed=basename(dir)==='connector'
const base=resolve(dir,boxed?'../..':'..')
const max=4*1024*1024
const admins=['project','shelf','connect']
const known=new Set(tools.map(t=>t.name.slice('paperlume_'.length)))
const queries=new Set(tools.filter(t=>t.annotations.readOnlyHint).map(t=>t.name.slice('paperlume_'.length)))
const unavailable='无法连接本机研光。请检查桌面版本与连接器路径。'
const uncertain='连接中断。请查询原记录，或用同一个 ticket 重试。'
const failure=error=>({ok:false,error})
const parse=b=>{
  try{
    const v=JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''))
    if(v&&typeof v.ok==='boolean')return v
  }catch{}
  return failure(uncertain)
}
function sorted(value){
  if(Array.isArray(value))return value.map(sorted)
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])]))
  return value
}
export function installation(profile=''){
  if(profile&&!/^[a-z0-9-]{1,24}$/.test(profile))throw Error('Invalid profile')
  const app=boxed&&!profile?resolve(dir,'..'):resolve(base,profile?'desktop/bin/Debug/net10.0-windows/win-x64':'app')
  const data=profile?resolve(app,'test-'+profile):existsSync(resolve(app,'portable.flag'))?resolve(app,'data'):resolve(base,'data')
  return {profile,data,exe:resolve(app,'PaperLume.exe')}
}

function nativeEnvironment(profile){
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
    !/OPENAI|API_?KEY|TOKEN|SECRET|PASSWORD|^GIT|^GH_|^PAPERLUME|^NODE_OPTIONS|^DOTNET_STARTUP_HOOKS|^CORECLR_/i.test(k)))
  if(profile){
    if(existsSync(resolve(base,'work/dotnet/dotnet.exe')))env.DOTNET_ROOT=resolve(base,'work/dotnet')
    env.PAPERLUME_TEST_PROFILE=profile
  }
  return env
}

function cold({profile,exe},body){
  if(!existsSync(exe))return failure(unavailable)
  const env=nativeEnvironment(profile)
  return new Promise(resolveResult=>{
    const child=spawn(exe,['--desk-call'],{windowsHide:true,env,stdio:['pipe','pipe','ignore'],cwd:base})
    const parts=[]
    let count=0
    const timer=setTimeout(()=>{child.kill();resolveResult(failure(uncertain))},180000)
    child.once('error',()=>{clearTimeout(timer);resolveResult(failure(unavailable))})
    child.stdout.on('data',b=>{
      count+=b.length
      if(count>8*1024*1024){child.kill();resolveResult(failure('结果太长，请缩小查询范围。'))}
      else parts.push(b)
    })
    child.on('close',()=>{clearTimeout(timer);resolveResult(parse(Buffer.concat(parts)))})
    child.stdin.on('error',()=>{})
    child.stdin.end(body)
  })
}
async function warm({data},body){
  let channel
  try{channel=(await readFile(resolve(data,'private/local-pipe'),'utf8')).trim()}catch{return}
  if(!/^PaperLume-Desk-[0-9a-f]{32}$/.test(channel))return
  return new Promise(done=>{
    const c=createConnection('\\\\.\\pipe\\'+channel)
    const parts=[]
    let n=0,didSend=false,finished=false
    function finish(value){if(finished)return;finished=true;c.destroy();done(value)}
    c.setTimeout(160000,()=>finish(failure(uncertain)))
    c.on('error',()=>finish(didSend?failure(uncertain):undefined))
    c.on('data',part=>{
      parts.push(part)
      n+=part.length
      if(n>8*1024*1024+4)finish(failure('请缩小查询范围。'))
    })
    c.on('end',()=>{
      const answer=Buffer.concat(parts)
      finish(answer.length>=4 && answer.readInt32LE(0)===answer.length-4?parse(answer.subarray(4)):failure(uncertain))
    })
    c.on('close',()=>finish(didSend?failure(uncertain):undefined))
    c.on('connect',()=>{
      const size=Buffer.alloc(4)
      size.writeUInt32LE(body.length)
      didSend=true
      c.write(Buffer.concat([size,body]))
    })
  })
}

// MCP processes requests sequentially. Reuse one hidden child for a short
// burst of offline calls. No listeners, discovery, background checks or
// automatic retries after a write may have reached the local database.
function offline({profile,exe}){
  let child,iterator,idle
  function dispose(){
    clearTimeout(idle)
    child?.stdin.end()
    child=iterator=undefined
  }
  async function send(packet){
    clearTimeout(idle)
    if(!child||child.exitCode!==null||child.stdin.destroyed){
      if(!existsSync(exe))return failure(unavailable)
      child=spawn(exe,['--desk-stream'],{windowsHide:true,env:nativeEnvironment(profile),stdio:['pipe','pipe','ignore'],cwd:base})
      const process=child
      child.on('error',()=>process.stdout.destroy())
      child.stdin.on('error',()=>process.stdout.destroy())
      iterator=child.stdout[Symbol.asyncIterator]()
    }
    const active=child,timer=setTimeout(()=>active.kill(),180000)
    try{
      const header=Buffer.alloc(4)
      header.writeUInt32LE(packet.length)
      child.stdin.write(Buffer.concat([header,packet]))
      const chunks=[]
      let length=0,expected=0
      while(!expected||length<expected){
        const {done,value}=await iterator.next()
        if(done)throw Error()
        chunks.push(value)
        length+=value.length
        if(!expected&&length>=4){
          const size=Buffer.concat(chunks,4).readInt32LE(0)
          if(size<2||size>8*1024*1024)throw Error()
          expected=size+4
        }
        if(expected&&length>expected)throw Error()
      }
      const result=parse(Buffer.concat(chunks,length).subarray(4))
      idle=setTimeout(dispose,12000)
      idle.unref()
      return result
    }catch{
      dispose()
      return failure(uncertain)
    }finally{clearTimeout(timer)}
  }
  return {dispose,send}
}

export async function invoke(target,action,params={},local=false,session){
  if(!known.has(action)&&!(local&&admins.includes(action)))return failure('没有该工作台操作。')
  if(!params||typeof params!=='object'||Array.isArray(params)||Object.hasOwn(params,'action'))return failure('请检查 JSON 参数。')
  const packet=Buffer.from(JSON.stringify(sorted({...params,action})))
  if(packet.length>max)return failure('单次输入不能超过 4 MB。')
  try{
    if(!admins.includes(action)){
      const result=await warm(target,packet)
      // The GUI may close just after accepting a pipe packet. Only queries
      // may fall back in that case. An ambiguous write always returns an error.
      if(result&&!(result.error===uncertain&&queries.has(action))){
        session?.dispose()
        return result
      }
      if(session)return await session.send(packet)
    }
    return await cold(target,packet)
  }catch{return failure(unavailable)}
}

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
const output=async value=>{
  if(!process.stdout.write(JSON.stringify(value)+'\n'))await once(process.stdout,'drain')
}
async function* messages(){
  let parts=[],n=0
  for await(const block of process.stdin){
    let index=0
    while(index<block.length){
      const next=block.indexOf(10,index)
      const item=block.subarray(index,next<0?block.length:next)
      n+=item.length
      if(n<=max+65536&&item.length)parts.push(item)
      if(next<0)break
      if(n>0)yield n>max+65536?null:Buffer.concat(parts).toString('utf8')
      n=0;parts=[];index=next+1
    }
  }
  if(n>0)yield n>max+65536?null:Buffer.concat(parts).toString('utf8')
}
// Record a single successful client handshake, without keeping requests,
// prompts or environment values. No heartbeat or recurring checks.
async function handshake(target){
  if(!existsSync(resolve(target.data,'library.sqlite3')))return
  const path=resolve(target.data,'private/codex-ready')
  const tmp=path+'-'+randomUUID()
  try{
    await writeFile(tmp,new Date().toISOString(),{flag:'wx'})
    await rename(tmp,path)
  }catch{await unlink(tmp).catch(()=>{})}
}
async function serve(target,session){
  const error=(id,code,message)=>output({jsonrpc:'2.0',id,error:{code,message}})
  let initialized=false
  for await(const line of messages()){
    let req
    if(line===null){await error(null,-32600,'Request too large');continue}
    try{req=JSON.parse(line)}catch{await error(null,-32700,'Invalid JSON');continue}
    if(req?.jsonrpc!=='2.0'||typeof req.method!=='string'){
      await error(null,-32600,'Invalid request');continue
    }
    if(!Object.hasOwn(req,'id')){
      if(initialized&&req.method==='notifications/initialized')void handshake(target)
      continue
    }
    const {id,method,params}=req
    if(!(typeof id==='string'||Number.isSafeInteger(id))){await error(null,-32600,'Invalid request id');continue}
    const send=result=>output({jsonrpc:'2.0',id,result})
    if(method==='initialize'){
      initialized=true
      await send({
        protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
        serverInfo:{name:'paperlume',title:'研光 · 本地科研工作台',version:'0.9.0'},
        instructions,capabilities:{tools:{listChanged:false}}
      })
    }else if(method==='ping')await send({})
    else if(!initialized)await error(id,-32600,'Initialize the session first')
    else if(method==='tools/list')await send({tools})
    else if(method==='tools/call'){
      const tool=tools.find(t=>t.name===params?.name)
      if(!tool){await error(id,-32602,'Unknown tool');continue}
      const args=params.arguments??{}
      const result=valid(args,tool.inputSchema)
        ?await invoke(target,tool.name.slice('paperlume_'.length),args,false,session)
        :failure('参数缺少必填项、类型有误或含多余字段。写入需包含 ticket，项目需使用短名。')
      await send({isError:!result.ok,content:[{type:'text',text:result.ok?JSON.stringify(result.data):result.error}]})
    }else await error(id,-32601,'Method not found')
  }
}
async function main(argv){
  let profile=''
  if(argv[0]==='--debug'){
    if(!argv[1])throw Error()
    profile=argv[1];argv=argv.slice(2)
  }
  const target=installation(profile)
  if(argv[0]==='--mcp'&&argv.length===1){
    const session=offline(target)
    try{return await serve(target,session)}finally{session.dispose()}
  }
  if(!argv.length||argv[0]==='--help'){
    return output({usage:'node tools/paperlume.mjs ACTION [--file request.json]   |   --mcp',actions:[...known,...admins],inbox:resolve(target.data,'inbox')})
  }
  if(argv[0]==='schema')return output(tools)
  let args={}
  if(argv[1]==='--file'&&argv.length===3){
    args=JSON.parse(readFileSync(argv[2],'utf8').replace(/^\uFEFF/,''))
  }else if(argv.length>1)throw Error()
  else if(argv[0]!=='projects'){
    let n=0
    const chunks=[]
    for await(const chunk of process.stdin){
      if((n+=chunk.length)>max)throw Error()
      chunks.push(chunk)
    }
    args=JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,''))
  }
  const result=await invoke(target,argv[0],args,true)
  await output(result)
  if(!result.ok)process.exitCode=2
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.stdout.on('error',()=>process.exit(1))
  main(process.argv.slice(2)).catch(async()=>{
    if(!process.argv.includes('--mcp'))await output(failure('请检查命令、文件路径与 UTF-8 JSON 请求。'))
    process.exitCode=2
  })
}
