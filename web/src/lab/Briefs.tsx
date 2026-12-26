import {useState} from 'react'
import {BookMarked,FilePenLine,GitCompare,Lightbulb,Route,ScanText,ShieldCheck} from 'lucide-react'
import './briefs.css'

const choices={
 read:{label:'找论文',icon:BookMarked,text:'围绕本项目的研究问题找 3–5 篇最相关的论文，优先核实顶会正式版本。按 DOI、arXiv 和标题查重，复用已有记录。把新文献按项目收录到研光，附原文链接、中文导读、最值得看的图表和局限。有开放全文时核对本地 PDF 页码，缺全文的保留题录并注明。'},
 route:{label:'排路线',icon:Route,text:'结合项目目标和已读进度，从本项目的论文里规划一条精读路线。在原文中逐页核对，每站只提一个能回答的问题。用 paperlume_route 存入研光，保留我的完成状态。'},
 compare:{label:'对比方法',icon:GitCompare,text:'比较最相关的工作。分清问题设定、方法、数据、计算成本和评价口径。给出能直接比较的部分、不可比的原因和原文页码。把对比关系和已核实的引用分别记入研光。'},
 plan:{label:'设计实验',icon:Lightbulb,text:'把研究问题拆成一个可证伪假设、最便宜的对照、固定变量、结果指标和停止条件。区分已有实测与待验证假设。把设计保存为项目素材，先不启动实验。'},
 rewrite:{label:'改写段落',icon:FilePenLine,text:'保留现有事实和数据，为选段给出 3 种英文写法，逐一附中文、优点和局限。参考可核实的顶会原文，标出论文链接、具体页码和借鉴原因。用 proposal 的 variants 交给我选择，保留手稿原文。'},
 draft:{label:'起草引言',icon:FilePenLine,text:'结合本项目已有资料和顶会相关工作，先提出一个问题明确、论证连贯的引言提纲，再给出中英文初稿。说明段落安排的理由，标出待补证据和原文链接。保存在独立的协作稿，保留已有手稿。'},
 review:{label:'核对论据',icon:ShieldCheck,text:'逐句检查主张和证据。区分已实测、合理推断和待验证的部分，找出最有可能推翻结论的反例。把依据写清到原文链接与页码。缺少证据时明确标出。'},
 explain:{label:'讲清选段',icon:ScanText,text:'结合本页前后文，用中文解释这段内容。先用一个例子说清动机，再给出符号含义、必要假设和适用边界。最后写一条可复用的双语笔记，保留论文及页码。'}
}
type Choice=keyof typeof choices
export type Target='draft'|'quote'|'pair'|'page'|'project'
const modes:Record<Target,Choice[]>={
 project:['read','route','draft','plan'],draft:['rewrite','review','compare','plan'],
 quote:['explain','review','compare','read'],page:['review','compare','route','read'],pair:['compare','review','route','plan']
}

export function Briefs({target,body,title,fill}:{target:Target;body:string;title:string;fill:(body:string,title:string)=>void}){
 const [last,pick]=useState<Choice>()
 const current=last&&body.endsWith(choices[last].text)?choices[last]:undefined
 function apply(k:Choice){
   const entry=choices[k],off=current===entry
   const prior=current?body.slice(0,-current.text.length).trimEnd():body.trimEnd()
   const next=off?prior:prior+(prior?'\n\n':'')+entry.text
   if(next.length>90000)return
   fill(next,!title||title===current?.label?off?'':entry.label:title)
   pick(off?undefined:k)
 }
 return <div className="briefs" role="group" aria-label="研究任务模板">
  {modes[target].map(k=>{
     const Item=choices[k]
     return <button type="button" key={k} aria-pressed={current===Item} title={Item.text}
       onClick={()=>apply(k)}><Item.icon/>{Item.label}</button>
  })}
 </div>
}
