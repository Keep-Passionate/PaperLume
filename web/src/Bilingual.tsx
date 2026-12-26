import {useEffect,useMemo,useRef,useState} from 'react'
import {BookMarked,ChevronRight,LocateFixed,MessageSquareText} from 'lucide-react'
import {useDesk} from './lab/types'
import {paragraphAt,readingBands,type Pair} from './paragraphPairs'
import {Button} from './ui'
import {motionAllowed} from './Appearance'
import './parallel.css'

export type Trace=(page:number,index:number,text:string)=>void
export function Bilingual({pairs,trace,selection,paper,page,name}:{pairs:Pair[];trace:Trace;selection?:string;paper:string;page:number;name:string}){
 const {active,show}=useDesk()
 const [focused,point]=useState(-1)
 const sections=useMemo(()=>readingBands(pairs),[pairs])
 const view=useRef<HTMLDivElement>(null)
 useEffect(()=>{
    if(!selection)return
    const i=paragraphAt(pairs,selection)
    if(i<0)return
    point(i)
    const row=view.current?.querySelector<HTMLElement>('[data-pair="'+i+'"]')
    const group=row?.closest('details')
    if(group)group.open=true
    const frame=requestAnimationFrame(()=>row?.scrollIntoView({block:'nearest',behavior:motionAllowed()?'smooth':'instant'}))
    return ()=>cancelAnimationFrame(frame)
 },[selection,pairs])
 function article({source,output}:Pair,i:number){
     function locate(){point(i);trace(page,i,source)}
     const title=(name+' · 第 '+page+' 页 · 第 '+(i+1)+' 段').slice(0,190)
     return <article key={i} data-pair={i} className={focused===i?'aligned':''}>
       <header>
         <button onClick={locate} title="在 PDF 中定位原文" aria-label={'定位第 '+(i+1)+' 段原文'}>
            <LocateFixed/>{String(i+1).padStart(2,'0')} / {String(pairs.length).padStart(2,'0')}
         </button>
         <span className="space"/>
         {active&&<>
           <Button label={'保存第 '+(i+1)+' 段双语证据'} onClick={()=>show({view:'capture',seed:{kind:'evidence',paper,page,title,quote:source,body:output}})}><BookMarked/></Button>
           <Button label={'向 Codex 追问第 '+(i+1)+' 段'} onClick={()=>show({view:'capture',seed:{kind:'question',paper,page,title,quote:source,
             body:'请结合原文核对下面这段译文，解释关键术语、隐含条件和与项目问题的关系。\n\n'+output}})}><MessageSquareText/></Button>
         </>}
       </header>
       <p className="duoOriginal" dir="auto">{source}</p>
       <p className="duoOutput" dir="auto">{output}</p>
     </article>
 }
 return <div className="duo">
   <p className="duoHelp">按原文顺序对照。点段号回看原文，双击 PDF 段落跟读。</p>
   <div ref={view}>
   {sections.map(({start,end,fold})=>{
      const rows=pairs.slice(start,end).map((row,offset)=>article(row,start+offset))
      if(!fold)return rows
      return <details key={start} className="duoFragments">
        <summary><ChevronRight/><b>短文本 · {end-start} 段</b>
          <span dir="auto">{pairs.slice(start,end).map(t=>t.source).join(' · ').slice(0,90)}</span>
        </summary>
        {rows}
      </details>
   })}
    </div>
 </div>
}
