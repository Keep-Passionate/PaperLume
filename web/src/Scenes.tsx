import {memo,useEffect,useRef} from 'react'
import {motionAllowed} from './Appearance'

// Both drawings share one small transparent layer. No library UI, paper text
// or bitmap is rasterised here. The drawing stops when it leaves the viewport.
type Pen=CanvasRenderingContext2D
const {sin,cos,PI,pow}=Math
const clamp=(v:number)=>Math.max(0,Math.min(1,v))
function tint(c:Pen,x:number,y:number,r:number,a:string,b:string){
 const g=c.createRadialGradient(x,y,1,x,y,r)
 g.addColorStop(0,a);g.addColorStop(1,b)
 c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
}
function silk(c:Pen,t:number,x:number,y:number,force:number,slide:number){
 const drift=(x-.56)*force*168+slide*52
 const lift=(y-.5)*force*124
 const a=sin(t*.43),b=cos(t*.62)
 tint(c,538+drift*.5,108+lift*.46,223,'#839db030','#7692aa00')
 tint(c,456+drift,228,186,'#73829f20','#52668b00')
 c.globalCompositeOperation='lighter'
 // Each fibre follows a different section of a twisting surface. The two
 // ridgelines cross between segments, so the folds change as the reader drags.
 for(let layer=0;layer<3;layer++){
  const g=c.createLinearGradient(15,0,785,0)
  const stops=layer===1?['#7083ac00','#52627c','#abccf1','#eff5ff','#e0d6c8','#c0c7d6','#8296b1']:
      layer===2?['#8492ac00','#4a5966','#7788a3','#96a9c9','#ece5d9','#c5c9ce','#848e9c']:
      ['#55688500','#667890','#728da1','#ffe5cd','#c6d9fe','#aac7ff','#819ab0']
  stops.forEach((v,i)=>g.addColorStop([0,.22,.39,.57,.66,.83,1][i],v))
  c.strokeStyle=g
  const n=layer===1?126:48
  for(let i=0;i<=n;i++){
   const u=i/n,l=u-.5
   const curve=sin(PI*(u+.14*a))
   const fold=sin(u*5.1+t*.32+layer)
   const bend=lift*(.5+.5*u)+b*11
   const spec=pow(.5+.5*cos(u*10+t*.78+layer*1.4),8)
   const rim=i===0||i===n
   c.globalAlpha=layer===1?(rim?.72:.088+.53*spec+.033*fold):(rim?.46:.052+spec*.18)
   c.lineWidth=rim?1.02:layer===1?.94:.68
   c.beginPath()
   if(layer===1){
    const px=343+drift*.32+24*l,py=174+b*18+l*90
    const qx=581+drift*.61+53*l,qy=81+lift*.55+l*106+32*curve-17*a
    const ux=103-l*64,uy=54+49*b+l*118, vx=101+37*l,vy=-18+fold*47+lift*.23
    c.moveTo(-20,241+l*54)
    c.bezierCurveTo(132,190+l*136,px-ux,py-uy,px,py)
    c.bezierCurveTo(px+ux,py+uy,qx-vx,qy-vy,qx,qy)
    c.bezierCurveTo(qx+vx,qy+vy,717,127+fold*62-136*l,845,25+135*l+15*a)
   }else if(layer===0){
    const px=378+drift*.36,py=139+69*l+bend*.36
    const qx=641+drift*.16,qy=145+34*a+28*l
    c.moveTo(-20,189+l*48)
    c.bezierCurveTo(212,314-l*120,px-133,py-(92+32*a+85*l),px,py)
    c.bezierCurveTo(px+133,py+(92+32*a+85*l),qx-87,qy+(68+bend+72*l),qx,qy)
    c.bezierCurveTo(qx+87,qy-(68+bend+72*l),743+drift*.3,53+lift+106*l,840,94+126*l)
   }else{
    const px=404+drift*.36,py=185+a*31+68*l
    const qx=679+drift*.35,qy=110+lift*.51+161*l+23*curve
    const slope=82+b*49+77*l
    c.moveTo(30,265-37*u)
    c.bezierCurveTo(183,300-l*116,px-121,py-slope,px,py)
    c.bezierCurveTo(px+121,py+slope,qx-127,qy-104-bend*.47,qx,qy)
    c.bezierCurveTo(qx+88,qy+72+bend*.325,766,159+48*b+90*l,845,121+96*l)
   }
   c.stroke()
  }
 }
 c.globalAlpha=1
 if(force>.01){
   c.globalAlpha=force*.57
   tint(c,x*800,y*300,135,'#cde3ff43','#aecfff00')
 }
 c.globalAlpha=1
 c.globalCompositeOperation='source-over'
}

function ink(c:Pen,t:number,x:number,y:number,force:number,slide:number){
 const wind=(x-.6)*force*51+slide*43,climb=(y-.5)*force*15
 c.fillStyle='#b75436'
 const scale=c.getTransform()
 c.beginPath();c.ellipse(526+wind*.47,86+climb,21*scale.d/scale.a,21,0,0,2*PI);c.fill()
 const peak=(x:number,center:number,s:number)=>Math.exp(-((x-center)**2)/(2*s*s))
 // Draw from the distant ridge to the near bank. A stroke and its lower
 // neighbours share the crest but lose relief towards the foot of the hill.
 for(let layer=0;layer<4;layer++){
  const ridge=new Float32Array(202)
  for(let k=0;k<ridge.length;k++){
   const v=k*4+wind*(.31+layer*.23)
   const summit=layer===0?86*peak(v,373,78)+67*peak(v,478,65)+70*peak(v,723,72)
     :layer===1?40*peak(v,328,91)+108*peak(v,630,86)+47*peak(v,749,46)
     :layer===2?66*peak(v,372,127)+30*peak(v,479,40)+107*peak(v,835,82)
     :114*peak(v,721,130)+18*peak(v,611,55)+44*peak(v,215,105)
   const rough=sin(v*.036+layer*6)*7+sin(v*.081+layer*3)*4+cos(v*.168+1.3*layer)*2.6+sin(v*.46)*1.6
   ridge[k]=188+36*layer-summit-rough+sin(t*.24+k*.035+layer)*2.9+climb*(layer+1)*.3
  }
  c.beginPath();c.moveTo(0,310)
  ridge.forEach((v,k)=>c.lineTo(k*4,v));c.lineTo(804,310);c.closePath()
  const fill=c.createLinearGradient(0,90+36*layer,0,202+36*layer)
  fill.addColorStop(0,['#d5d6cd','#bdc3bc','#929d97','#62716c'][layer])
  fill.addColorStop(1,'#f8f8f3')
  c.fillStyle=fill;c.fill()
  c.strokeStyle=layer<2?'#5b6b63':'#33433f'
  for(let j=0;j<39;j++){
    const u=j/39
    c.lineWidth=j===0?.76:.55;c.globalAlpha=(1-u)*(layer+1)*.098
    c.beginPath()
    for(let k=0;k<ridge.length;k++){
     const h=ridge[k]+u*(219+layer*36-ridge[k])+sin(k*.11+j*.22+t*.27)*u*6
     if(!k)c.moveTo(0,h);else c.lineTo(k*4,h)
    }
    c.stroke()
  }
  c.globalAlpha=1
 }
 c.strokeStyle='#545d55';c.lineCap='round'
 for(let i=0;i<5;i++){
   const a=320+i*25+sin(t*.19)*29+wind*.5,b=68-11*i+sin(i*2)*11+cos(t*.5+i)*4
   const size=5.2-i*.44,wing=2+sin(i*2+t*1.4)*2.4
   c.lineWidth=1.05
   c.beginPath();c.moveTo(a-size,b-wing);c.quadraticCurveTo(a-2,b-wing*.78,a,b)
   c.quadraticCurveTo(a+2,b-wing,a+size,b-wing-.3);c.stroke()
 }
}
export const Flow=memo(function Flow({index}:{index:number}){
 const ref=useRef<HTMLCanvasElement>(null)
 const selected=useRef(index)
 useEffect(()=>{selected.current=index},[index])
 useEffect(()=>{
  const canvas=ref.current!,banner=canvas.closest('section')!
  const ctx=canvas.getContext('2d',{alpha:true})
  if(!ctx)return
  const c=ctx,media=window.matchMedia('(prefers-reduced-motion:reduce)')
  let width=0,height=0,ticket=0,visible=false,run=false,prior=0,timer=0,phase=0
  let x=.6,y=.45,tx=x,ty=y,power=0,want=0,slide=0,last=selected.current
  const draw=()=>{
    if(!width||!height)return
    if(last!==selected.current){slide=run?Math.sign(selected.current-last):0;last=selected.current}
    slide*=.935
    x+=(tx-x)*.16;y+=(ty-y)*.16;power+=(want-power)*.13
    c.clearRect(0,0,800,300)
    const light=document.documentElement.dataset.theme==='light'
    const fn=light?ink:silk
    fn(c,phase+selected.current*.38,x,y,power,slide)
  }
  function tick(ms:number){
    if(!run)return
    phase+=Math.min(85,ms-prior)/1000;prior=ms
    draw()
    const idle=document.documentElement.dataset.theme==='light'?89:34
    timer=window.setTimeout(()=>{ticket=requestAnimationFrame(tick)},power>.02||Math.abs(slide)>.03?14:idle)
  }
  function sync(){
    const show=visible&&!document.hidden&&!document.documentElement.hasAttribute('data-resting')&&motionAllowed()
    if(show!==run){
      run=show
      if(show)ticket=requestAnimationFrame(tick)
      else{clearTimeout(timer);cancelAnimationFrame(ticket);power=0;slide=0}
    }
    draw()
  }
  const resize=new ResizeObserver(([e])=>{
    width=e.contentRect.width;height=e.contentRect.height
    if(!width||!height)return
    const scale=Math.min(1.6,devicePixelRatio||1,1540/width)
    canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale)
    c.setTransform(canvas.width/800,0,0,canvas.height/300,0,0);draw()
  })
  const move=(e:PointerEvent)=>{
    if(!run)return
    const box=canvas.getBoundingClientRect()
    tx=clamp((e.clientX-box.left)/box.width);ty=clamp((e.clientY-box.top)/box.height)
    want=tx>.12?1:.18
  }
  const leave=()=>{want=0;tx=.6;ty=.45}
  const io=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting&&!!entry.intersectionRatio;sync()})
  const motion=new MutationObserver(sync)
  resize.observe(canvas);io.observe(canvas);motion.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion','data-theme','data-resting']})
  media.addEventListener('change',sync);document.addEventListener('visibilitychange',sync)
  banner.addEventListener('pointermove',move);banner.addEventListener('pointerleave',leave)
  return ()=>{
    run=false;clearTimeout(timer);cancelAnimationFrame(ticket);resize.disconnect();io.disconnect();motion.disconnect()
    media.removeEventListener('change',sync);document.removeEventListener('visibilitychange',sync)
    banner.removeEventListener('pointermove',move);banner.removeEventListener('pointerleave',leave)
  }
 },[])
 return <div className="flowArt" aria-hidden="true"><canvas ref={ref}/></div>
})
