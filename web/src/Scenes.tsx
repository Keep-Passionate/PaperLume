import {memo} from 'react'
import {Check,ChevronDown,Palette} from 'lucide-react'
import {Menu} from './ui'

const themes=[
  {key:'light',name:'湖光',hint:'水彩山湖 · 清透列表'},
  {key:'paper',name:'秋刊',hint:'暖纸朱墨 · 编号目录'},
  {key:'dark',name:'星轨',hint:'蓝紫夜空 · 卡片书架'}
]
type ChoiceProps={theme:string;select:(key:string)=>void;compact?:boolean}
export function ThemeChoices({theme,select,compact}:ChoiceProps){
 return <div className={'schemes '+(compact?'column':'')}>
  {themes.map(({key,name,hint})=><button type="button" key={key} aria-pressed={theme===key} onClick={()=>select(key)}>
   <span className={'swatch scene-'+key}><i/><i/><i/></span>
   <span><b>{name}</b><small>{hint}</small></span>{theme===key&&<Check/>}
  </button>)}
 </div>
}
export function ThemeSwitch({theme,select}:ChoiceProps){
 return <Menu label="切换外观" trigger={<><Palette/><span>{themes.find(t=>t.key===theme)?.name}</span><ChevronDown size={14}/></>} cls="themeToggle">
   {()=> <ThemeChoices compact theme={theme} select={select}/>}
 </Menu>
}
function range(n:number){return Array.from({length:n},(_,i)=>i)}
function Engraving(){
 return <svg className="engraving" aria-hidden="true" viewBox="0 0 520 224" preserveAspectRatio="xMidYMid slice" fill="none">
  <defs>
   <linearGradient id="press" x1="0" y1="0" x2="0" y2="1">
    <stop stopColor="#bc4520"/><stop offset="1" stopColor="#f19754"/>
   </linearGradient>
   <pattern id="grain" width="4" height="4" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="2" r=".62" fill="#ffe3a0" opacity=".6"/>
   </pattern>
  </defs>
  <g className="disc"><circle cx="342" cy="103" r="76" fill="url(#press)"/><circle cx="342" cy="103" r="76" fill="url(#grain)"/></g>
  <g stroke="#a05b30" strokeWidth=".8" opacity=".72">
   {range(12).map(i=><path key={i} d={'M-6 '+(131+i*7)+' Q 66 '+(202+i*3)+' 145 '+(120+i*6)+' T 288 '+(130+i*5)+' T 509 '+(91+i*8)}/>)}
  </g>
  <path d="M0 167 Q120 197 228 125 T387 147 Q477 208 540 115 V240 H0Z" fill="#f6f0df"/>
  <g stroke="#9f3f22" strokeWidth=".9">
   {range(24).map(i=><path key={i} d={'M0 '+(167+i*4)+' Q120 '+(197+i*4)+' 228 '+(125+i*6)+' T387 '+(147+i*5)+' Q477 '+(208+i)+' 540 '+(115+i*6)}/>)}
  </g>
  <path d="M0 215 C220 142 240 244 375 132 Q465 43 560 109 V240 H0Z" fill="#f6f0df"/>
  <g stroke="#47382a" strokeWidth="1.15">
   {range(33).map(i=><path key={i} d={'M0 '+(215+i*4)+' C220 '+(142+i*4)+' 240 '+(244+i*4)+' 375 '+(132+i*4.7)+' Q465 '+(43+i*5)+' 560 '+(109+i*4)}/>)}
  </g>
  <g fill="#523824"><path d="M178 60q12 0 18 6q3-7 18-10q-12 5-17 15q-8-8-19-11ZM224 40q10 0 14 4q3-5 13-8q-8 5-13 12q-6-6-14-8ZM154 80q7 0 11 3q4-5 11-5q-8 4-11 9q-5-5-11-7Z"/></g>
 </svg>
}
function Cosmos(){
 return <svg aria-hidden="true" className="cosmos" viewBox="0 0 600 235" fill="none">
 <defs>
  <radialGradient id="aurora"><stop stopColor="#93dbff"/><stop offset=".42" stopColor="#7163ef"/><stop offset="1" stopColor="#5148f5" stopOpacity="0"/></radialGradient>
  <radialGradient id="eclipse" cx=".29" cy=".23" r=".85"><stop stopColor="#dbf6ff"/><stop offset=".25" stopColor="#92c6ff"/><stop offset=".63" stopColor="#7460d5"/><stop offset="1" stopColor="#222750"/></radialGradient>
  <linearGradient id="nebula" x2="1" y2="1"><stop stopColor="#2c355f"/><stop offset=".5" stopColor="#aaaaff"/><stop offset="1" stopColor="#484584"/></linearGradient>
  <path id="sparkle" d="M0-9 Q1-1 8 0 Q1 1 0 9 Q-1 1-8 0 Q-1-1 0-9Z"/>
 </defs>
 <circle cx="340" cy="120" r="205" fill="url(#aurora)" opacity=".45"/>
 {range(70).map(i=><circle key={i} cx={32+(i*71.4)%550} cy={7+(i*i*12.63)%223} r={.4+(i*11.3)%1.13} opacity={.4+(i*31.2)%.55} fill="#d2d6ff"/>)}
 <g transform="translate(340 120) rotate(-19)">
  <g stroke="url(#nebula)" strokeWidth=".8">
   <ellipse rx="266" ry="95"/><ellipse rx="202" ry="70"/><ellipse rx="132" ry="49"/>
   <ellipse rx="92" ry="150" transform="rotate(60)" strokeDasharray="2 7"/>
   <circle r="94" strokeDasharray="2 4"/>
  </g>
  <circle r="61" fill="url(#eclipse)"/>
  <path d="M-132 0A132 49 0 0 0 132 0M-141 0A141 53 0 0 0 141 0" stroke="#ccdeff" strokeWidth="1.3"/>
  <g className="satellite"><circle cx="132" r="8" fill="#ffcaaa"/><circle cx="132" r="14" stroke="#ffd2b5" opacity=".44"/></g>
  <g fill="#a5ebff"><circle cx="-202" r="6"/><circle cy="-70" r="3"/><circle cx="188" cy="25" r="4"/></g>
 </g>
 {[[184,35],[450,158],[83,130],[540,84],[246,70],[283,196]].map(([x,y],i)=><use key={i} href="#sparkle" x={x} y={y} fill="#fff6d9" className="glint" style={{animationDelay:-i*.92+'s'}}/>)}
 </svg>
}
export const Scenery=memo(function Scenery({theme}:{theme:string}){
 if(theme==='paper')return <Engraving/>
 if(theme==='dark')return <Cosmos/>
 return <div className="shimmer" aria-hidden="true">{range(5).map(i=><i key={i} style={{animationDelay:-i*.71+'s',width:12+i*5,left:(i%2?11:-9)+i*2,top:i*5}}/>)}</div>
})
