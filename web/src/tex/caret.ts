// The native textarea keeps its IME, undo, selection and screen-reader support.
// Prefer native value ranges on newer WebView2 versions. The mirror is only
// needed for older versions and positions with no measurable native box.
export type NativeRange=AbstractRange&{getBoundingClientRect():DOMRect;disconnect():void}
export type NativeField=HTMLTextAreaElement&{createValueRange?:(from:number,to:number)=>NativeRange}
export function caretBox(el:HTMLTextAreaElement,pos:number){
 const rect=el.getBoundingClientRect()
 const field=el as NativeField
 if(field.createValueRange){
   let range:NativeRange|undefined
   try{
      range=field.createValueRange(pos,pos)
      const r=range.getBoundingClientRect()
      if(r.height>0&&Number.isFinite(r.left)&&Number.isFinite(r.top))
         return {x:r.left,y:r.top,height:r.height}
   }catch{}finally{range?.disconnect()}
 }
 const value=el.value
 const css=getComputedStyle(el)
 const height=parseFloat(css.lineHeight)||24
 if(value.length>35000){
   return {x:rect.left+12,y:rect.top+(pos/Math.max(1,value.length))*el.scrollHeight-el.scrollTop,height}
 }
 const mirror=document.createElement('div')
 const pin=document.createElement('span')
 Object.assign(mirror.style,{
   position:'fixed',left:'0',top:'0',width:el.clientWidth+'px',margin:'0',height:'auto',boxSizing:'border-box',
   padding:css.padding,font:css.font,fontFamily:css.fontFamily,fontSize:css.fontSize,letterSpacing:css.letterSpacing,
   lineHeight:css.lineHeight,tabSize:css.tabSize,whiteSpace:'pre-wrap',wordBreak:css.wordBreak,
   overflowWrap:'break-word',visibility:'hidden',pointerEvents:'none',contain:'layout paint style'
 })
 mirror.append(document.createTextNode(value.slice(0,pos)))
 pin.textContent=value.slice(pos,value.indexOf('\n',pos)<0?undefined:value.indexOf('\n',pos))||'\u200b'
 mirror.append(pin)
 document.body.append(mirror)
 const x=rect.left+pin.offsetLeft-el.scrollLeft,y=rect.top+pin.offsetTop-el.scrollTop
 mirror.remove()
 return {x,y,height}
}
export function restoreLine(el:HTMLTextAreaElement,pos:number){
 const {y,height}=caretBox(el,pos)
 const rect=el.getBoundingClientRect()
 const line=y-rect.top+el.scrollTop
 el.scrollTop=Math.max(0,line-Math.max(0,(el.clientHeight-height)*.27))
}
