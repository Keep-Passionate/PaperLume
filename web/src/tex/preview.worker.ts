import {renderText,type RenderRequest} from './format'
self.onmessage=(event:MessageEvent<RenderRequest>)=>{
 const {data}=event
 try{self.postMessage(renderText(data))}
 catch{self.postMessage({id:data.id,html:'',problems:[{line:1,reason:'请检查当前节的公式和括号。'}],elapsed:0})}
}
