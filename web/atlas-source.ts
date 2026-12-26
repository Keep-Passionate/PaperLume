type ProjectStyle='orbit'|'ridge'|'prism'|'tide'

// Geometry lives in a fixed drawing coordinate system. Rasterize once in a
// developer tool. The app animates layers and handles pointer targets separately.
const pi=Math.PI, tau=2*pi,{sin,cos,pow,abs}=Math
function random(seed:number){
 return ()=>{seed=(Math.imul(1664525,seed)+1013904223)|0;return (seed>>>0)/4294967296}
}
const w=880,h=428
function render(style:ProjectStyle,light:boolean){
 const canvas=new OffscreenCanvas(w*2,h*2),c=canvas.getContext('2d')!
 c.scale(2,2)
 const rand=random(871)
 const ink=light?'35,57,60':'207,228,255',gold=light?'160,75,43':'255,223,168'
 const aColor=light?'74,105,112':'130,164,222',bColor=light?'63,92,80':'156,197,207'
 function pen(rgb:string,opacity:number){return 'rgba('+rgb+','+Math.min(1,Math.max(0,opacity))+')'}
 function halo(x:number,y:number,r:number,rgb:string,opacity:number){
   const g=c.createRadialGradient(x,y,0,x,y,r)
   g.addColorStop(0,pen(rgb,opacity));g.addColorStop(.45,pen(rgb,opacity*.36));g.addColorStop(1,pen(rgb,0))
   c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
 }
 function ellipse(cx:number,cy:number,rx:number,ry:number,angle:number,alpha:number,dash=0){
   c.beginPath();c.ellipse(cx,cy,rx,ry,angle,0,tau);c.strokeStyle=pen(ink,alpha);c.lineWidth=.65
   if(dash)c.setLineDash([dash,dash*1.95])
   c.stroke();c.setLineDash([])
 }
 function flare(x:number,y:number,r:number,paint:string,alpha=1){
   halo(x,y,r*5,paint,alpha*.28)
   c.fillStyle=pen(paint,alpha)
   c.beginPath()
   c.moveTo(x-r*1.35,y);c.quadraticCurveTo(x,y-.4,x,y-r*1.55)
   c.quadraticCurveTo(x+.15,y,x+r*1.35,y);c.quadraticCurveTo(x,y+.4,x,y+r*1.55)
   c.quadraticCurveTo(x-.15,y,x-r*1.35,y);c.fill()
 }
 const ridge=style==='ridge'||style==='tide'
 for(let i=0;i<1550;i++){
   const x=rand()*w,y=rand()*h,size=rand()
   const m=Math.max(0,sin(pi*x/w))*sin(pi*y/h)
   c.fillStyle=pen(i%7?ink:gold,(light?.26:.43)*m*rand())
   c.fillRect(x,y,size+.25,size+.25)
 }
 let az=style==='prism'?.83:0
 if(!ridge){
   const cx=459,cy=216
   halo(454,186,228,light?'168,186,173':'100,146,197',light?.10:.19)
   halo(602,234,166,light?'245,208,160':'146,125,181',light?.18:.13)
   ellipse(cx,cy,333,159,-.211,.23,2)
   ellipse(cx,cy,386,82,-.233,.34)
   ellipse(cx,cy,296,97,.239,.21)
   ellipse(cx,cy,270,189,.009,.19,1.2)
   ellipse(cx,cy,125,104,.351,.16)
   for(let i=0;i<156;i++){
     const t=i*tau/156
     const x=cx+333*cos(t)*.978-159*sin(t)*-.209
     const y=cy+159*sin(t)*.978+333*cos(t)*-.209
     if(i%13===0)flare(x,y,i%26===0?3:2,ink,.76)
   }
   // A twisted annular surface. Oblique projection preserves the central hole.
   const point=(u:number,v:number,puff=0)=>{
     if(style==='prism'){
       const ring=161+37*cos(4*u+.3)+53*cos(v+u*2)+puff
       const x=ring*cos(u)*1.12,y=ring*sin(u)*.52+49*sin(v+u*2)+55*cos(2*u-.2)
       return [cx+x*.94+y*.34,cy+y*.96-x*.24]
     }
     const warp=cos(3*u+.68+az)+.28*sin(u-v)
     const a=64+10*sin(u*3+1.7)
     const r=169+16*sin(3*u+1.12)+a*cos(v+.46*sin(u*2))+puff
     const x=r*cos(u)*1.14
     const y=(r*sin(u))*.46+(a*sin(v)*.86+warp*62)*.86
     return [cx+x*.97+y*.211,cy+y*.985-x*.204]
   }
   function thread(count:number,offset:number){
     for(let j=0;j<count;j++){
       const v=tau*(j/count+offset)
       const highlight=pow(.5+.5*cos(v-.1),3.7)
       const color=cos(v+1.4)>.82?bColor:sin(v+.5)>.35?aColor:ink
       const strong=j%9===0
       c.strokeStyle=pen(color,(strong?.32:.13)+highlight*.14)
       c.lineWidth=strong?.87:.56
       c.beginPath()
       for(let i=0;i<=440;i++){
         const u=tau*i/440
         const [x,y]=point(u,v)
         if(!i)c.moveTo(x,y);else c.lineTo(x,y)
       }
       c.stroke()
     }
   }
   thread(98,.0)
   for(let j=0;j<114;j++){
     const u=j*tau/114
     c.beginPath()
     for(let v=0;v<=72;v++){
       const [x,y]=point(u,tau*v/72)
       if(v===0)c.moveTo(x,y);else c.lineTo(x,y)
     }
     c.lineWidth=.45;c.strokeStyle=pen(ink,j%6?.09:.23);c.stroke()
   }
   // A fine grain field follows the same surface, with no per-frame iteration.
   const colors=[ink,aColor,bColor,gold]
   for(let j=0;j<8;j++){
     c.fillStyle=pen(colors[j%4],j<4?.34:.66)
     for(let k=0,n=(j%4===3?950:j%4===0?10800:3600);k<n;k++){
       const u=rand()*tau,v=rand()*tau
       const [x,y]=point(u,v,(rand()-.5)*(k%3?4:50)*rand())
       const r=.38+rand()*(j<4?.52:.91)
       c.fillRect(x,y,r,r)
     }
   }
   ellipse(cx,cy,369,38,.104,.44)
   const [dx,dy]=point(1.3,.76)
   flare(dx,dy,5,gold)
   for(const t of [.35,1.8,2.6,3.5,4.5,5.8]){
     const [x,y]=point(t,t*1.3)
     flare(x,y,rand()*3+2,ink,.91)
   }
 }else{
   halo(460,215,246,light?'144,190,175':'77,139,165',light?.12:.18)
   halo(596,168,163,light?'210,155,116':'213,139,97',light?.16:.17)
   const hill=(x:number,y:number)=>{
     const b=(cx:number,cy:number,sx:number,sy:number)=>Math.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2))
     const wave=sin(x*.043+cos(x*.022)*.7+y*.091)+sin(y*.14+x*.01)+.4*sin(x*.12)
     if(style==='tide'){
       const a=x*.012-y*.035
       const crest=(1+cos(a+.46*sin(a)))/2
       const waveHeight=74+49*sin(x*.006-.66)+15*sin(y*.126)
       return 144+y*1.89-crest*waveHeight+21*cos(a+.1*y)+sin(a*3.5)*8
     }
     const height=43*b(522,32,205,38)+163*b(503,40,93,25)+85*b(317,58,65,34)+87*b(691,65,64,30)+53*b(190,69,89,26)
     return 183+y*1.75-height-wave*(.6+height*.043)-32*cos(x*.004-2)
   }
   const sunX=style==="tide"?334:598,sunY=style==="tide"?105:116
   ellipse(sunX,sunY,83,83,0,.36,2)
   ellipse(sunX,sunY,57,57,0,.19)
   c.beginPath();c.arc(sunX,sunY,34,0,tau)
   const disk=c.createLinearGradient(0,sunY-34,0,sunY+34)
   disk.addColorStop(0,light?'#b96646':'#ffe1b7');disk.addColorStop(1,light?'#c59174':'#d39174')
   c.fillStyle=disk;c.fill()
   const bg=light?'253,253,250':'10,11,13'
   for(let j=0;j<117;j++){
     c.beginPath();c.moveTo(0,h)
     for(let x=0;x<=w;x+=2)c.lineTo(x,hill(x,j))
     c.lineTo(w,h)
     c.fillStyle=pen(bg,light?.73:.72);c.fill()
     c.lineWidth=j%6===0?1.1:.66
     c.strokeStyle=pen(j>63?bColor:ink,(j%6===0?.76:.47)*(.2+.8*sin(j*pi/117)));c.stroke()
     for(let p=0;p<220;p++){
       const x=w*rand(),y=hill(x,j)
       c.fillStyle=pen(p%20?ink:gold,.45+rand()*.45)
       c.fillRect(x,y-.3,rand()*1.3+.62,rand()*1.1+.62)
     }
   }
   for(const [x,y,x2,y2] of [[130,246,489,64],[322,178,680,156],[490,65,748,256]]){
     c.beginPath();c.moveTo(x,y);c.quadraticCurveTo((x+x2)/2,Math.min(y,y2)-104,x2,y2)
     c.lineWidth=.85;c.strokeStyle=pen(ink,.48);c.setLineDash([2.4,3]);c.stroke();c.setLineDash([])
     flare(x,y,5,gold);flare(x2,y2,5,ink)
   }
 }
 c.globalCompositeOperation='destination-in'
 const mask=(horizontal:boolean,stops:number[])=>{
   const g=c.createLinearGradient(0,0,horizontal?w:0,horizontal?0:h)
   for(let i=0;i<4;i++)g.addColorStop(stops[i],i===0||i===3?'transparent':'#000')
   c.fillStyle=g;c.fillRect(0,0,w,h)
 }
 mask(true,[0,.13,.87,1]);mask(false,[0,.12,.81,.96])
 return canvas
}
