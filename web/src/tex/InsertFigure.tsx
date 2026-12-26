import {useEffect,useRef,useState} from 'react'
import {ImagePlus,Loader2,RefreshCw} from 'lucide-react'
import {call,explain,start} from '../bridge'
import {Modal} from '../ui'
import {escapeTex} from './article'
import {figureText,validFigureLabel} from './figures'

type Asset={name:string}
function encode(part:Blob){
 return new Promise<string>((resolve,reject)=>{
   const reader=new FileReader()
   reader.onerror=()=>reject(Error('无法读取图片，请重新选择。'))
   reader.onload=()=>resolve(String(reader.result).split(',')[1])
   reader.readAsDataURL(part)
 })
}
async function transfer(file:File,clipboard:boolean){
 if(!clipboard){
   try{return await start<Asset>('texFigure',{},[file]).promise}
   catch(e){
     if(!(e instanceof DOMException)&&!/postMessageWithAdditionalObjects/.test(explain(e)))throw e
   }
 }
 const step=192*1024,id=crypto.randomUUID().replaceAll('-','')
 let offset=0
 try{
   while(offset<file.size){
     const part=file.slice(offset,offset+step)
     const bytes=await encode(part)
     const last=offset+part.size===file.size
     const result=await call<Asset|true>('texImagePart',{id,bytes,offset,last})
     if(last&&result!==true)return result
     offset+=part.size
   }
   throw Error('图片为空或传输中断。')
 }catch(e){
    if(offset>0)void call('texImagePart',{id,offset,abort:true}).catch(()=>{})
    throw e
 }
}
type Props={text:string;file?:File;clipboard?:boolean;close:()=>void;insert:(snippet:string)=>void}
function available(text:string){
  let k=1
  while(text.includes('\\label{fig:plot-'+k+'}'))k++
  return 'fig:plot-'+k
}
export function InsertFigure({text,file,clipboard=false,close,insert}:Props){
  const [source,pick]=useState<File|undefined>(file)
  const [percent,resize]=useState(84)
  const [caption,describe]=useState(''),[label,key]=useState(()=>available(text))
  const [url,view]=useState(''),[error,report]=useState(''),[size,measure]=useState('')
  const [busy,setBusy]=useState(false),[drag,hover]=useState(false)
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  useEffect(()=>{
    report('');measure('');view('')
    if(!source)return
    if(!source.size||(!/\.(?:jpe?g|png)$/i.test(source.name)&&!source.type)||source.size>16*1024*1024||
      (source.type&&!['image/jpeg','image/png'].includes(source.type))){
      report('请选择不超过 16 MB 的 PNG 或 JPEG。')
      return
    }
    const href=URL.createObjectURL(source)
    view(href)
    return ()=>URL.revokeObjectURL(href)
  },[source])
  const warning=!validFigureLabel(label)?'标签应以英文字母开头，仅含字母、数字、冒号、点、加减号或下划线。':
    text.includes('\\label{'+label+'}')?'正文中已有同名标签，请更换。':''
  async function add(){
    if(!source||!size||warning||busy)return
    setBusy(true);report('')
    try{
      const data=await transfer(source,clipboard&&file===source)
      if(mounted.current)insert(figureText(data.name,percent,escapeTex(caption),label))
    }catch(e){if(mounted.current)report(explain(e))}
    finally{if(mounted.current)setBusy(false)}
  }
  return <Modal title="插入本机图片" close={()=>{if(!busy)close()}}>
    <div className="insertImage" onPaste={e=>{
       const file=e.clipboardData.files[0]
       if(file&&!busy&&file.type.startsWith('image/')){e.preventDefault();pick(file)}
    }} onDrop={e=>{
       e.stopPropagation();e.preventDefault();hover(false)
       if(!busy&&e.dataTransfer.files.length===1)pick(e.dataTransfer.files[0])
    }} onDragOver={e=>{e.stopPropagation();e.preventDefault();hover(true)}} onDragLeave={()=>hover(false)}>
      <label className={'chooseImage'+(drag?' dragging':'')}>
       <input type="file" disabled={busy} aria-label="选择本机图片" accept=".png,.jpeg,.jpg" onChange={e=>{if(e.target.files?.[0])pick(e.target.files[0]);e.target.value=''}}/>
       {url?<><img style={{width:percent+'%'}} alt="插图预览" src={url}
           onLoad={e=>{const {naturalWidth:w,naturalHeight:h}=e.currentTarget
             if(w>10000||h>10000||w*h>20000000){report('单边最多 10000 像素，合计不超过 2000 万像素。');return}
             measure(w+' × '+h)
           }} onError={()=>report('这张图片无法预览，请换一张。')}/>
           <span><RefreshCw/>更换图片</span></>:
          <><ImagePlus/><b>选择、粘贴或拖入图片</b><small>PNG 或 JPEG · 最大 16 MB</small></>}
      </label>
      <label className="figureRatio">栏宽
        <input aria-label="插图宽度" disabled={busy} type="range" min={10} max={100} value={percent} onChange={e=>resize(+e.target.value)}/>
        <output>{percent}%</output><small>{size}</small>
      </label>
      <label className="field">图注<input autoComplete="off" autoFocus={!!source} disabled={busy} value={caption} onChange={e=>describe(e.target.value)}
       maxLength={700} aria-label="图注" placeholder="描述图中最重要的一处对比"/></label>
      <label className="field">引用标签<input autoComplete="off" disabled={busy} value={label} onChange={e=>key(e.target.value)}
       maxLength={89} aria-label="引用标签"/></label>
      <small role="status" className={warning||error?'figureError':''}>
        {warning||error||<>正文中用 <code>{'\\ref{'+label+'}'}</code> 引用。交稿时可将源码和插图一起打包。</>}
      </small>
      <footer>
        <button className="secondary" onClick={close} disabled={busy}>取消</button>
        <button className="primary" onClick={add} disabled={!size||!!warning||busy}>
          {busy?<Loader2 className="spin"/>:<ImagePlus/>}{busy?'正在插入':'插入正文'}</button>
      </footer>
    </div>
  </Modal>
}
