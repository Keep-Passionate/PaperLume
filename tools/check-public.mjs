import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'

// An additional guard against accidentally committing a local library or
// credentials, including explicitly forced files. Never echo a match.
const denied=/(^|\/)(?:data|work|app(?:-[^/]*)?|dist|private|node_modules|\.env[^/]*|.*\.(?:txt|sqlite\d?(?:-wal|-shm)?|db|pem|key|pfx|secrets|token|dpapi|zip|lnk|local\.(?:json|md)))(?:\/|$)/i
const credential=/(?:sk-(?:proj-|svcacct-|admin-)?[a-zA-Z0-9_-]{24,}|github_pat_[a-zA-Z0-9_]{25,}|gh[pours]_[a-zA-Z0-9]{25,}|-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----|https?:\/\/[^\s/:]{1,80}:[^\s/]{1,256}@github\.com)/i
const secrets=[process.env.OPENAI_API_KEY,process.env.GH_TOKEN,process.env.GITHUB_TOKEN].filter(x=>x?.length>15)
const needles=secrets.flatMap(x=>[Buffer.from(x),Buffer.from(x,'utf16le')])
const env={...process.env}
for(const k of Object.keys(env))if(/openai|token|secret|api_key/i.test(k))delete env[k]
const git=(args,input)=>execFileSync('git',args,{input,env,stdio:['pipe','pipe','pipe'],maxBuffer:160*1024*1024})
const fail=()=>{console.error('Publication blocked. Inspect the private-file rules, credentials and Git object size locally. No matched value was logged.');process.exitCode=1}
const safe=buf=>!needles.some(x=>buf.includes(x))&&!credential.test(buf.toString('latin1'))&&!credential.test(buf.toString('utf16le'))
if(process.argv.includes('--self-test')){
 assert(!safe(Buffer.from('sk-'+('x'.repeat(36)))))
 assert(!safe(Buffer.from('ghp_'+('q'.repeat(30)),'utf16le')))
 assert(denied.test('data/private/openai.dpapi')&&denied.test('desktop/test/library.sqlite3'))
 assert(safe(Buffer.from('Environment.GetEnvironmentVariable("OPENAI_API_KEY")')))
 console.log('Publication rules passed synthetic checks.')
}else{
 try{
  const ids=new Set()
  for(const rec of git(['ls-files','-s','-z']).toString().split('\0')){
    if(!rec)continue
    const i=rec.indexOf('\t'),name=rec.slice(i+1)
    if(i<0||denied.test(name)||!safe(Buffer.from(name)))throw Error()
    ids.add(rec.slice(0,i).split(' ')[1])
  }
  if(process.argv.includes('--history')){
    const refs=new Set(['--all'])
    const {readFileSync}=await import('node:fs')
    if(!process.stdin.isTTY&&!process.argv.includes('--dry-run')){
      for(const line of readFileSync(0,'utf8').trim().split('\n')){
        if(!line)continue
        const id=line.split(' ')[1]
        if(/^[0-9a-f]{40,64}$/.test(id)&&!/^0+$/.test(id))refs.add(id)
      }
    }
    for(const rec of git(['rev-list','--objects',...refs]).toString().trim().split('\n')){
      if(!rec)continue
      const [sha,...tail]=rec.split(' ')
      if(denied.test(tail.join(' ')))throw Error()
      ids.add(sha)
    }
  }
  const batch=git(['cat-file','--batch'],[...ids].join('\n')+'\n')
  let pos=0
  for(const id of ids){
    const stop=batch.indexOf(10,pos)
    if(stop<0)throw Error()
    const [sha,kind,size]=batch.subarray(pos,stop).toString().split(' ')
    if(sha!==id||!kind||!/^\d+$/.test(size))throw Error()
    pos=stop+1
    const end=pos+Number(size)
    if(batch[end]!==10||!safe(batch.subarray(pos,end)))throw Error()
    pos=end+1
  }
  console.log('Publication check passed for '+ids.size+' local Git objects.')
 }catch{fail()}
}
