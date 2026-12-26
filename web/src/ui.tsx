import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ThemeSwitch} from './Appearance'
import {Check,Copy,Minus,Square,X,Maximize2,ChevronDown} from 'lucide-react'
import {call,useEvent} from './bridge'

export function Button({label,children,onClick,active,disabled=false,cls=''}:{label:string;children:ReactNode;onClick:()=>void;active?:boolean;disabled?:boolean;cls?:string}){
 return <button type="button" title={label} aria-label={label} className={'icon '+(active?'on ':'')+cls} disabled={disabled} onClick={onClick}>{children}</button>
}
export function WindowControls({initial}:{initial:boolean}){
 const [max,set]=useState(initial)
 useEvent<{maximized:boolean}>('window',d=>set(d.maximized))
 useEffect(()=>set(initial),[initial])
 return <><ThemeSwitch/><div className="win no-drag">{[['min','最小化',<Minus/>],['max',max?'还原':'最大化',max?<Copy/>:<Square/>],['close','关闭',<X/>]].map(([action,label,icon])=><button key={String(action)} aria-label={String(label)} title={String(label)} onClick={()=>call('window',{action})}>{icon}</button>)}</div></>
}
export function Modal({title,children,close,wide=false}:{title:string;children:ReactNode;close:()=>void;wide?:boolean}){
 const box=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const dialog=box.current!; dialog.showModal();return ()=>dialog.close()},[])
 return <dialog ref={box} className={wide?'wide':''} onCancel={e=>{e.preventDefault();close()}} onMouseDown={e=>{if(e.target===box.current){const b=box.current.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom) close()}}}>
   <div className="dialogTitle"><h2>{title}</h2><Button label="关闭弹窗" onClick={close}><X/></Button></div>{children}
 </dialog>
}
export function Palette({options,value,onChange}:{options:string[];value:string;onChange:(color:string)=>void}){
 return <div className="palette">{options.map((c,i)=><button key={c} type="button" aria-label={'颜色 '+(i+1)} onClick={()=>onChange(c)} style={{background:c}}>{value.toLowerCase()===c.toLowerCase()&&<Check size={14}/>}</button>)}</div>
}
export function Menu({label,trigger,cls='',children,align='right'}:{label:string;trigger:ReactNode;cls?:string;children:(hide:()=>void)=>ReactNode;align?:'left'|'right'}){
 const [open,set]=useState(false), el=useRef<HTMLDivElement>(null)
 const [pos,place]=useState<React.CSSProperties>({})
 useEffect(()=>{
   if(!open)return
   function outside(e:Event){if(!el.current?.contains(e.target as Node))set(false)}
   function key(e:KeyboardEvent){if(e.key==='Escape')set(false)}
   document.addEventListener('pointerdown',outside,true);document.addEventListener('scroll',outside,true);window.addEventListener('resize',outside);document.addEventListener('keydown',key)
   return ()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('scroll',outside,true);window.removeEventListener('resize',outside);document.removeEventListener('keydown',key)}
 },[open])
 function toggle(){
  const r=el.current!.getBoundingClientRect()
  place({...(innerHeight-r.bottom>270?{top:r.bottom+5}:{bottom:innerHeight-r.top+5}),...(align==='left'?{left:Math.min(r.left,innerWidth-245)}:{right:Math.max(9,Math.min(innerWidth-r.right,innerWidth-245))})})
  set(!open)
 }
 return <div ref={el} className="menu" onClick={e=>e.stopPropagation()}>
  <button type="button" className={cls||'icon'} onClick={toggle} aria-label={label} title={label} aria-expanded={open}>{trigger}</button>
  {open&&<div role="menu" className="popup" style={pos} onClick={()=>set(false)}>{children(()=>set(false))}</div>}
 </div>
}
export function Select({value,options,onChange,label,cls=''}:{value:string;options:Record<string,string>;onChange:(k:string)=>void;label:string;cls?:string}){
 return <label className={'select '+cls} title={label}><span>{options[value]}</span><ChevronDown size={14}/><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
}

// Let Windows handle moving, snapping and restoring. Do not send geometry to
// WebView2 on animation frames or on every pointer move inside the document.
export function useWindowDrag(){
 useEffect(()=>{
   function caption(target:EventTarget|null){
     if(!(target instanceof Element)||target.closest('button,input,textarea,a,select,.select,.no-drag,.split,.menu,.readerTitle h3,[contenteditable]'))return null
     return target.closest<HTMLElement>('.drag')
   }
   let pending:AbortController|undefined
   function begin(ev:PointerEvent){
     pending?.abort()
     if(ev.defaultPrevented||!ev.isPrimary||ev.button!==0||!caption(ev.target))return
     pending=new AbortController()
     const ticket=pending
     const end=()=>ticket.abort()
     const move=(e:PointerEvent)=>{
       if(ev.pointerId!==e.pointerId)return
       if(!(e.buttons&1))return end()
       if(Math.abs(e.screenX-ev.screenX)+Math.abs(e.screenY-ev.screenY)<3)return
       end()
       void call('window',{action:'move'})
     }
     const opts={signal:ticket.signal}
     window.addEventListener('pointermove',move,opts)
     window.addEventListener('pointercancel',end,opts)
     window.addEventListener('pointerup',end,opts)
     window.addEventListener('blur',end,opts)
   }
   function maximize(e:MouseEvent){
     if(!e.defaultPrevented&&e.button===0&&caption(e.target))void call('window',{action:'max'})
   }
   window.addEventListener('pointerdown',begin)
   window.addEventListener('dblclick',maximize)
   return ()=>{
     pending?.abort()
     window.removeEventListener('pointerdown',begin)
     window.removeEventListener('dblclick',maximize)
   }
 },[])
}
