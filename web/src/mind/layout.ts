import type { Branch } from './tree'

export interface NodeBox {
  item:Branch; x:number; y:number; width:number; height:number
  depth:number; side:number; expanded:boolean; color:string
}
export interface Curve { from:NodeBox; to:NodeBox; path:string }
export interface Frame { boxes:NodeBox[]; curves:Curve[]; x:number; y:number; width:number; height:number }
export interface Camera { x:number; y:number; zoom:number }
const GAP=17, BRIDGE=74
export const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value))
const width=(depth:number)=>depth===0?266:depth===1?218:198
const height=(depth:number)=>depth===0?160:depth===1?86:78

export function layout(root:Branch,expanded:Set<string>):Frame {
  const boxes:NodeBox[]=[], curves:Curve[]=[]
  const spans=new Map<string,number>()
  const span=(node:Branch,depth:number):number=>{
    let size=height(depth)
    if (expanded.has(node.id) && node.children.length) {
      size=Math.max(size,node.children.reduce((sum,c)=>sum+span(c,depth+1)+GAP,-GAP))
    }
    spans.set(node.id,size)
    return size
  }
  const center:NodeBox={item:root,x:0,y:0,width:width(0),height:height(0),depth:0,side:0,expanded:true,color:'jade'}
  boxes.push(center)
  const left:Branch[]=[],right:Branch[]=[]
  // A branch stays on the same side while siblings expand or collapse.
  for (const [i,item] of root.children.entries()) {
    span(item,1)
    if (i%2===0) left.push(item)
    else right.push(item)
  }
  const place=(parent:NodeBox,children:Branch[],side:number)=>{
    const depth=parent.depth+1
    const total=children.reduce((n,c)=>n+spans.get(c.id)!+GAP,-GAP)
    let start=parent.y-total/2
    for (const item of children) {
      const space=spans.get(item.id)!
      const y=start+space/2
      const ax=parent.x+side*(parent.width/2)
      const bx=ax+side*BRIDGE
      const x=bx+side*width(depth)/2
      const color=item.kind==='manual'?'plum':item.kind==='notes'||item.kind==='note'?'amber':
        depth>1?parent.color:item.kind==='abstract'?'mint':side<0?'jade':'ocean'
      const child:NodeBox={item,depth,side,color,x,y,width:width(depth),height:height(depth),expanded:expanded.has(item.id)}
      boxes.push(child)
      const ay=parent.y+clamp((y-parent.y)*.19,-parent.height*.28,parent.height*.28)
      const d='M '+ax+' '+ay+' C '+(ax+side*BRIDGE*.57)+' '+ay+' '+(bx-side*BRIDGE*.55)+' '+y+' '+bx+' '+y
      curves.push({from:parent,to:child,path:d})
      if (child.expanded) place(child,item.children,side)
      start+=space+GAP
    }
  }
  place(center,left,-1)
  place(center,right,1)
  let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
  for (const box of boxes) {
    x=Math.min(x,box.x-box.width/2-15)
    y=Math.min(y,box.y-box.height/2)
    r=Math.max(r,box.x+box.width/2+15)
    b=Math.max(b,box.y+box.height/2)
  }
  return {boxes,curves,x,y,width:r-x,height:b-y}
}

export function fit(frame:Frame,width:number,height:number):Camera {
  const zoom=clamp(Math.min((width-64)/frame.width,(height-94)/frame.height),.18,1.1)
  return {x:width/2-(frame.x+frame.width/2)*zoom,y:(height-38)/2-(frame.y+frame.height/2)*zoom,zoom}
}

export function zoomAt(pose:Camera,x:number,y:number,amount:number):Camera {
  const zoom=clamp(amount,.18,2.4)
  const k=zoom/pose.zoom
  return {x:x-(x-pose.x)*k,y:y-(y-pose.y)*k,zoom}
}
