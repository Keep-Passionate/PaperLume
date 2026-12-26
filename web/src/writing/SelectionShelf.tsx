import {useLayoutEffect,useRef,type RefObject} from 'react'
import {createPortal} from 'react-dom'
import {BookOpenCheck,MessagesSquare,Quote,X} from 'lucide-react'
import {caretBox} from '../tex/caret'

// Only measure after a deliberate selection, never on ordinary keystrokes.
export function SelectionShelf({field,source,capture}:{field:RefObject<HTMLTextAreaElement|null>;source:()=>void;capture:(kind:'question'|'note')=>void}){
 const bar=useRef<HTMLDivElement>(null),dismiss=useRef(()=>{})
 useLayoutEffect(()=>{
  const el=field.current,node=bar.current
  if(!el||!node)return
  let frame=0,dismissed='',dragging=false
  const tag=()=>el.selectionStart+'-'+el.selectionEnd
  const hide=()=>{node.hidden=true}
  function place(){
    frame=0
    if(!el||!node||dragging||tag()===dismissed||document.activeElement!==el||el.selectionStart===el.selectionEnd||document.querySelector('dialog[open]')){hide();return}
    const r=el.getBoundingClientRect()
    const from=caretBox(el,el.selectionStart)
    const above=from.y>=r.top+47
    const end=above?from:caretBox(el,el.selectionEnd)
    if(from.y>=r.bottom||end.y+end.height<r.top){hide();return}
    node.hidden=false
    const x=Math.max(8,Math.min(innerWidth-node.offsetWidth-8,Math.max(r.left,Math.min(r.right-node.offsetWidth,end.x-24))))
    const y=above?from.y-node.offsetHeight-6:Math.min(end.y+end.height+6,r.bottom-node.offsetHeight)
    Object.assign(node.style,{left:Math.round(x)+'px',top:Math.round(y)+'px'})
  }
  const queue=()=>{if(!frame)frame=requestAnimationFrame(place)}
  const press=()=>{dragging=true;dismissed='';hide()}
  const release=()=>{dragging=false;queue()}
  dismiss.current=()=>{dismissed=tag();hide()}
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!node.hidden){e.preventDefault();dismiss.current()}}
  el.addEventListener('pointerdown',press)
  el.addEventListener('select',queue)
  el.addEventListener('focus',queue)
  el.addEventListener('blur',hide)
  el.addEventListener('keydown',key)
  el.addEventListener('keyup',queue)
  el.addEventListener('scroll',queue)
  window.addEventListener('pointerup',release)
  window.addEventListener('pointercancel',release)
  const observer=new ResizeObserver(queue);observer.observe(el)
  place()
  return ()=>{
    cancelAnimationFrame(frame);observer.disconnect()
    el.removeEventListener('pointerdown',press);el.removeEventListener('select',queue)
    el.removeEventListener('focus',queue);el.removeEventListener('blur',hide)
    el.removeEventListener('keydown',key);el.removeEventListener('keyup',queue)
    el.removeEventListener('scroll',queue);window.removeEventListener('pointerup',release)
    window.removeEventListener('pointercancel',release)
  }
 },[field])
 function act(fn:()=>void){
   if(bar.current)bar.current.hidden=true
   fn()
 }
 return createPortal(<div className="selectionShelf" role="toolbar" aria-label="选中原句" ref={bar} onMouseDown={e=>e.preventDefault()}>
  <button onClick={()=>act(source)}><BookOpenCheck/>关联依据</button>
  <button onClick={()=>act(()=>capture('question'))}><MessagesSquare/>问 Codex</button>
  <button onClick={()=>act(()=>capture('note'))}><Quote/>存素材</button>
  <button aria-label="隐藏选区操作" onClick={()=>dismiss.current()}><X/></button>
 </div>,document.body)
}
