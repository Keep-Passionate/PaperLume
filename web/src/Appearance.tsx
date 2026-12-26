import {createContext,useContext,useMemo,useRef,type ReactNode} from 'react'
import {allowThemeSnapshot} from './ambient'
import {flushSync} from 'react-dom'
import {Check,Moon,Sun} from 'lucide-react'
import {explain,notify} from './bridge'

export type Mode='light'|'dark'
const Appearance=createContext<{mode:Mode;set:(mode:Mode)=>void}>({mode:'dark',set:()=>{}})
export function AppearanceProvider({children,mode,change}:{children:ReactNode;mode:Mode;change:(k:string,v:string)=>Promise<void>}){
 const value=useMemo(()=>({mode,set:(v:Mode)=>{void change('theme',v).catch(e=>notify(explain(e)))}}),[mode,change])
 return <Appearance.Provider value={value}>{children}</Appearance.Provider>
}
export function motionAllowed(){
 return document.documentElement.dataset.motion!=='off'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
export function ThemeSwitch(){
 const {mode,set}=useContext(Appearance)
 const previous=useRef(-Infinity)
 const light=mode==='light'
 const label=light?'切换至曜黑':'切换至素白'
 return <button className="themeSwitch no-drag" aria-label={label} title={label} type="button" onClick={e=>{
   const next=light?'dark':'light'
   const now=performance.now(),gap=now-previous.current
   previous.current=now
   if(!motionAllowed()||typeof document.startViewTransition!=='function'||!allowThemeSnapshot(innerWidth,innerHeight,devicePixelRatio||1,gap)){
     set(next)
     return
   }
   const rect=e.currentTarget.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2
   const radius=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y))
   const transition=document.startViewTransition(()=>{flushSync(()=>set(next))})
   transition.ready.then(()=>{
     document.documentElement.animate({clipPath:['circle(0px at '+x+'px '+y+'px)','circle('+radius+'px at '+x+'px '+y+'px)']},{
       duration:410,easing:'cubic-bezier(.24,.75,.22,1)',pseudoElement:'::view-transition-new(root)'
     })
   }).catch(()=>{})
 }}>
  <Sun className="sun"/><Moon className="moon"/>
 </button>
}
export function ModeOptions({value,change}:{value:string;change:(v:Mode)=>void}){
 return <div className="modeOptions" aria-label="外观主题">{(['light','dark'] as const).map(m=>
  <button type="button" className={'modeChoice '+m} aria-pressed={value===m} key={m} onClick={()=>change(m)}>
   <i className="modeMiniature" aria-hidden><i/><i/><i/><i/></i>
   <span>{m==='light'?<Sun/>:<Moon/>}{m==='light'?'素白':'曜黑'}{value===m&&<Check/>}</span>
  </button>)}</div>
}
