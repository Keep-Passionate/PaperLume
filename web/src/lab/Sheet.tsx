import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ChevronLeft,Loader2,Search,X} from 'lucide-react'
import {Button} from '../ui'
import {explain,notify,useStable} from '../bridge'
import {useDesk,type Panel} from './types'

export function Sheet({title,children,back,actions,wide=false,close,foot,changed=false,center=false}:{
 title:string;children:ReactNode;back?:Panel;actions?:ReactNode;wide?:boolean;close?:()=>void
 foot?:ReactNode;changed?:boolean;center?:boolean
}){
 const {active,show}=useDesk()
 const el=useRef<HTMLDialogElement>(null)
 const [confirm,ask]=useState<Panel|null>()
 const leave=(panel?:Panel)=>{
   if(changed){ask(panel||null);return}
   if(close&&!panel)close()
   else show(panel)
 }
 useEffect(()=>{
   const d=el.current!
   d.showModal()
   d.querySelector<HTMLInputElement>('[data-focus]')?.focus()
   return ()=>d.close()
 },[])
 return <dialog className={'labSheet'+(wide?' expanded':'')+(center?' spotlight':'')} ref={el}
   onCancel={e=>{e.preventDefault();if(confirm!==undefined)ask(undefined);else leave()}}
   onMouseDown={e=>{
     if(e.target!==el.current)return
     const r=el.current!.getBoundingClientRect()
     if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)leave()
   }}>
  <header className="labSheetBar">
   {back&&<Button label="返回列表" onClick={()=>leave(back)}><ChevronLeft/></Button>}
   <div><small>{active?.title||'PaperLume'}</small><h2>{title}</h2></div>
   <div className="space"/>{actions}
   <Button label="关闭面板" onClick={()=>leave()}><X/></Button>
  </header>
  {confirm!==undefined&&<div className="labConfirm"><b>还有未保存的内容</b><span className="space"/>
   <button className="secondary" onClick={()=>ask(undefined)}>继续编辑</button>
   <button className="danger" onClick={()=>{if(close&&!confirm)close();else show(confirm||undefined)}}>放弃修改</button>
  </div>}
  <div className="labSheetBody">{children}</div>
  {foot&&<footer className="labSheetFoot">{foot}</footer>}
 </dialog>
}
export function Finder({value,onChange,label,auto=true,onKeyDown}:{value:string;onChange:(s:string)=>void;label:string;auto?:boolean;onKeyDown?:(e:React.KeyboardEvent<HTMLInputElement>)=>void}){
 return <div className="labFind"><Search/>
  <input type="text" spellCheck={false} autoComplete="off" data-focus={auto||undefined} value={value} aria-label={label} placeholder={label} onChange={e=>onChange(e.target.value)} onKeyDown={onKeyDown}/>
  {value&&<Button label="清空搜索词" onClick={()=>onChange('')}><X/></Button>}
 </div>
}
export function Blank({children}:{children:ReactNode}){return <div className="labBlank">{children}</div>}
export const Busy=()=> <div className="labBlank"><Loader2 className="spin"/>正在读取</div>

export function useAction(){
 const [busy,set]=useState(false),[error,report]=useState('')
 const locked=useRef(false)
 const run=useStable(async(fn:()=>Promise<void>)=>{
  if(locked.current)return
  locked.current=true;set(true);report('')
  try{await fn()}catch(e){report(explain(e))}
  finally{locked.current=false;set(false)}
 })
 return {busy,run,error:error?<div role="alert" className="labMessage">{error}</div>:null,report}
}
