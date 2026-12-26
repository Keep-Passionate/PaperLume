// A full screen reveal snapshots both themes. Limit the size of each RGBA
// image to about 16 MiB, and avoid capturing a burst of rapid switches.
export function allowThemeSnapshot(width:number,height:number,scale:number,gapMs:number){
 return gapMs>=3500&&width*height*scale*scale<=4*1024*1024
}

// Decorative motion gets one deadline, never a recurring scan. Fast pointer
// events only move the deadline. Completion indicators run independently.
export function restAfterInactivity(change:(paused:boolean)=>void,delay=30_000){
 let alarm:ReturnType<typeof setTimeout>|undefined
 let until=0
 let asleep:boolean|undefined
 function update(value:boolean){
   if(asleep===value)return
   asleep=value
   change(value)
 }
 function stop(){
   if(alarm!==undefined)clearTimeout(alarm)
   alarm=undefined
 }
 function expire(){
   const left=until-performance.now()
   if(left>0)alarm=setTimeout(expire,Math.ceil(left))
   else{alarm=undefined;update(true)}
 }
 function activity(){
   until=performance.now()+delay
   if(alarm===undefined)alarm=setTimeout(expire,delay)
   update(false)
 }
 function suspend(){stop();update(true)}
 return {activity,suspend,dispose:stop}
}

export function observeAmbientMotion(){
 const root=document.documentElement
 const watch=restAfterInactivity(paused=>root.toggleAttribute('data-resting',paused))
 const listeners=new AbortController()
 const opts={passive:true,signal:listeners.signal}
 let here=false
 const sync=()=>{
   here=!document.hidden&&document.hasFocus()
   if(here)watch.activity()
   else watch.suspend()
 }
 const activity=()=>{if(here)watch.activity()}
 for(const event of ['focus','blur','pageshow'])window.addEventListener(event,sync,opts)
 document.addEventListener('visibilitychange',sync,opts)
 for(const event of ['pointermove','pointerdown','keydown','wheel','input'])
   window.addEventListener(event,activity,{...opts,capture:true})
 sync()
 return ()=>{
   listeners.abort()
   watch.dispose()
   root.removeAttribute('data-resting')
 }
}
