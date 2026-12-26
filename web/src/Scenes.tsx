import {memo,useEffect,useRef} from 'react'

// A small local canvas beneath the controls. Only the light traces and motes
// are redrawn. The cover, text and the rest of the library remain compositor layers.
export const Prism=memo(function Prism(){
 const ref=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
  const canvas=ref.current!,banner=canvas.closest('section')!
  const ctx=canvas.getContext('2d',{alpha:true})
  if(!ctx)return
  const c=ctx,media=window.matchMedia('(prefers-reduced-motion:reduce)')
  let width=0,height=0,ticket=0,visible=false,allow=false,previous=0,tid=0
  let x=.73,y=.48,tx=x,ty=y,power=0,want=0
  const particles=Array.from({length:50},(_,n)=>({x:.33+((n*43)%101)/151,y:.04+((n*651)%983)/1100,s:n*.57,v:.5+(n%13)*.064}))
  function trace(t:number){
    const w=width,h=height
    c.clearRect(0,0,w,h)
    x+=(tx-x)*.16;y+=(ty-y)*.16
    power+=(want-power)*.13
    const hue=c.createLinearGradient(w*.15,0,w,0)
    hue.addColorStop(0,'#6277ff00')
    hue.addColorStop(.32,'#7983ff')
    hue.addColorStop(.57,'#86efff')
    hue.addColorStop(.76,'#bea7ff')
    hue.addColorStop(1,'#ff9cc6')
    c.strokeStyle=hue
    c.lineWidth=.85
    const lift=(y-.5)*power*.22
    for(let i=0;i<11;i++){
      const wave=Math.sin(t*.62+i*.25)
      c.globalAlpha=.105+Math.abs(wave)*.055
      c.beginPath()
      c.moveTo(w*.13,h*(1.04-i*.012))
      c.bezierCurveTo(w*.45,h*(1.04-wave*.21+i*.014),w*.48,h*(.53+i*.018+lift),w*.68,h*(.72+i*.009+wave*.031+lift))
      c.bezierCurveTo(w*.87,h*(1.03-i*.025-lift),w*.93,h*(.46+i*.01+wave*.07),w*1.06,h*(.33+i*.016+lift))
      c.stroke()
    }
    for(const p of particles){
      const px=(p.x+Math.sin(t*.35+p.s)*.012)*w,py=(p.y+Math.cos(t*.5+p.s)*.052)*h
      const bright=(Math.sin(t*p.v+p.s)*.5+.5)**2
      c.globalAlpha=.14+.76*bright
      c.fillStyle=p.s%2<1?'#cff5ff':'#f8dcff'
      const r=p.v*(bright+.43)
      c.beginPath();c.arc(px,py,r*.82,0,Math.PI*2);c.fill()
      if(bright>.8&&r>1.44){
        c.globalAlpha=(bright-.8)*2.8
        c.fillRect(px-.45,py-r*3,.9,r*6);c.fillRect(px-r*3,py-.4,r*6,.8)
      }
    }
    if(power>.015){
     const radius=Math.min(199,w*.22)
     const glow=c.createRadialGradient(x*w,y*h,0,x*w,y*h,radius)
     glow.addColorStop(0,'#b9cdff52');glow.addColorStop(.35,'#788bff28');glow.addColorStop(1,'#7275eb00')
     c.fillStyle=glow;c.globalAlpha=power;c.globalCompositeOperation='lighter'
     c.fillRect(x*w-radius,y*h-radius,radius*2,radius*2)
     c.globalCompositeOperation='source-over'
    }
    c.globalAlpha=1
  }
  function tick(ms:number){
    if(!allow)return
    if(ms-previous>=(power>.02?30:55)){trace(ms/1000);previous=ms}
    tid=window.setTimeout(()=>{ticket=requestAnimationFrame(tick)},power>.015?26:48)
  }
  function sync(){
    const run=visible&&!document.hidden&&document.documentElement.dataset.motion!=='off'&&!media.matches
    if(allow===run)return
    allow=run
    if(run)ticket=requestAnimationFrame(tick)
    else{clearTimeout(tid);cancelAnimationFrame(ticket);c.clearRect(0,0,width,height)}
  }
  const resize=new ResizeObserver(([e])=>{
    width=e.contentRect.width;height=e.contentRect.height
    if(!width||!height)return
    const scale=Math.min(1.25,devicePixelRatio||1)
    canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale)
    c.setTransform(scale,0,0,scale,0,0)
  })
  const move=(e:PointerEvent)=>{
    if(!allow)return
    const box=canvas.getBoundingClientRect()
    tx=(e.clientX-box.left)/box.width;ty=(e.clientY-box.top)/box.height
    want=tx>.36?1:.22
  }
  const leave=()=>{want=0;tx=.73;ty=.48}
  const observe=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting&&!!entry.intersectionRatio;sync()})
  const motion=new MutationObserver(sync)
  resize.observe(canvas);observe.observe(canvas);motion.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']})
  media.addEventListener('change',sync);document.addEventListener('visibilitychange',sync)
  banner.addEventListener('pointermove',move);banner.addEventListener('pointerleave',leave)
  return ()=>{
    allow=false;clearTimeout(tid);cancelAnimationFrame(ticket);resize.disconnect();observe.disconnect();motion.disconnect()
    media.removeEventListener('change',sync);document.removeEventListener('visibilitychange',sync)
    banner.removeEventListener('pointermove',move);banner.removeEventListener('pointerleave',leave)
  }
 },[])
 return <div className="prism" aria-hidden="true"><img src="/prism.png" alt="" draggable={false} decoding="async"/><s/><canvas ref={ref}/></div>
})
