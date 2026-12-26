import {useEffect,useState,type RefObject} from 'react'
import {createPortal} from 'react-dom'
import {BookOpen,CornerDownLeft,Hash,Sigma} from 'lucide-react'
import {useStable} from '../bridge'
import type {LocalRef,Section} from '../writing/document'
import {complete,prefix,type Completion,type Prefix} from './complete'
import {caretBox} from './caret'

type Props={
 source:RefObject<HTMLTextAreaElement|null>;section:string;sections:Section[];slots:()=>Map<string,LocalRef>;project:Set<string>
 apply:(prefix:Prefix,item:Completion)=>void
}
type Menu={token:Prefix;items:Completion[];at:number;pos:number;left:number;top:number;width:number;original:string}
export function Suggest({source,section,sections,slots,project,apply}:Props){
 const [menu,show]=useState<Menu>()
 const hide=useStable(()=>show(undefined))
 const open=useStable((force=false)=>{
   const el=source.current
   if(!el||el!==document.activeElement||el.selectionStart!==el.selectionEnd||document.querySelector('dialog[open]'))return hide()
   const pos=el.selectionStart
   const token=prefix(el.value,pos,force)
   if(!token)return hide()
   const items=complete(token,sections,token.mode==='cite'?slots():new Map(),project)
   if(!items.length||!force&&token.mode==='command'&&items.length===1&&items[0].text===el.value.slice(token.from,token.to))return hide()
   const pt=caretBox(el,pos)
   const rect=el.getBoundingClientRect()
   const width=Math.min(414,Math.max(284,rect.width))
   const est=items.length*40+43
   const x=Math.min(innerWidth-width-12,Math.max(12,pt.x-16))
   const y=Math.max(rect.top,Math.min(rect.bottom-pt.height,pt.y))
   const top=(y+pt.height+est+8<innerHeight||y<est+8)?y+pt.height+4:y-est-6
   show({token,items,pos,at:0,left:x,top:Math.min(innerHeight-est-10,Math.max(8,top)),width,original:el.value})
 })
 const accept=useStable((index:number)=>{
   const el=source.current
   if(!menu||!el||el.value!==menu.original||el.selectionStart!==menu.pos||el.selectionEnd!==menu.pos){hide();return}
   const item=menu.items[index]
   hide()
   apply(menu.token,item)
   if(item.left===item.right&&item.left<item.text.length)requestAnimationFrame(()=>open())
 })
 const key=useStable((e:KeyboardEvent)=>{
   if(e.isComposing||e.defaultPrevented)return
   if(e.ctrlKey&&(e.code==='Space'||e.key==='/')&&!e.altKey){
     e.preventDefault();e.stopPropagation();open(true);return
   }
   if(!menu||e.key==='Shift')return
   if(e.altKey||e.ctrlKey||e.metaKey){hide();return}
   switch(e.key){
     case 'Escape':hide();break
     case 'ArrowDown':case 'ArrowUp':
       show({...menu,at:(menu.at+(e.key==='ArrowDown'?1:-1)+menu.items.length)%menu.items.length})
       break
     case 'Enter':case 'Tab':accept(menu.at);break
     case 'ArrowLeft':case 'ArrowRight':case 'Home':case 'End':case 'PageDown':case 'PageUp':hide();return
     default:return
   }
   e.preventDefault();e.stopPropagation()
 })
 useEffect(()=>{
   const el=source.current
   if(!el)return
   let animation=0
   const schedule=(event:Event)=>{
      cancelAnimationFrame(animation)
      if((event as InputEvent).isComposing){hide();return}
      animation=requestAnimationFrame(()=>open())
   }
   el.addEventListener('input',schedule)
   el.addEventListener('keydown',key)
   el.addEventListener('pointerdown',hide)
   el.addEventListener('blur',hide)
   el.addEventListener('compositionstart',hide)
   el.addEventListener('wheel',hide)
   window.addEventListener('resize',hide)
   return ()=>{
     cancelAnimationFrame(animation)
     el.removeEventListener('input',schedule)
     el.removeEventListener('keydown',key)
     el.removeEventListener('pointerdown',hide)
     el.removeEventListener('blur',hide)
     el.removeEventListener('compositionstart',hide)
     el.removeEventListener('wheel',hide)
     window.removeEventListener('resize',hide)
   }
 },[source,section,key,open,hide])
 if(!menu)return null
 const {width,left,top,items,at}=menu
 const Icon=menu.token.mode==='label'?Hash:menu.token.mode==='cite'?BookOpen:Sigma
 return createPortal(<div className="texSuggest" role="listbox" aria-label="LaTeX 补全" style={{width,left,top}}
     onMouseDown={e=>e.preventDefault()}>
   {items.map((it,i)=><button key={it.title} type="button" role="option" title={it.detail} tabIndex={-1}
       aria-selected={i===at} onClick={()=>accept(i)}>
      <Icon/><code>{it.title}</code><span>{it.detail}</span>{at===i&&<CornerDownLeft/>}
   </button>)}
   <div className="suggestKeys">{menu.token.mode==='cite'?'论文引用':menu.token.mode==='label'?'本稿标签':'LaTeX'}<i/>↑ ↓ 选择　Tab 插入　Esc 关闭</div>
 </div>,document.body)
}
