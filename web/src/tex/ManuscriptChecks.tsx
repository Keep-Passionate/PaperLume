import {ArrowUpRight,BookOpenCheck,Check,CircleAlert,FileText} from 'lucide-react'
import {useMemo} from 'react'
import type {Section} from '../writing/document'
import {checkManuscript,type Finding} from './checks'
import {originOf,type Origin} from './article'
import './checks.css'

type Props={
 sections:Section[];missing:string[];stale:boolean;proof?:{origins:Origin[];issues?:{line:number;label:string}[]}
 jump:(id:string,row:number)=>void;lookup:(key:string)=>void;choose:()=>void
}
export function Checks({sections,missing,stale,proof,jump,lookup,choose}:Props){
 const result=useMemo(()=>checkManuscript(sections,missing),[sections,missing])
 const marks:Finding[]=[]
 if(proof&&!stale)for(const item of proof.issues||[]){
   const section=originOf(proof.origins,item.line)
   if(section)marks.push({...section,title:item.label,detail:'检查这一段里的公式、表格或链接。'})
 }
 const total=result.count+marks.length
 const rows=[...marks,...result.findings]
 return <div className="typeReview">
    <header>
      <div><span>整稿检查</span><small>{result.sections} 节正文</small></div>
      <h3 data-ok={!total}>{total?<><CircleAlert/>{total} 处需要核对</>:<><Check/>未发现常见排版问题</>}</h3>
      <dl>
       {[[result.citations,'文献引用'],[result.links,'交叉引用'],[result.figures,'插图'],[result.tables,'表格']].map(([value,label])=>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </header>
    <p>点击条目可回到章节原行。{!proof?'编译后可定位超出版心的段落。':stale?'请重新编译，更新版心检查。':'版心检查来自上次编译。'}</p>
    {rows.map((v,i)=><div className="issueRow" key={v.id+'-'+i}>
      <button onClick={()=>jump(v.id,v.row)}>
        <span>{v.name} · 第 {v.row} 行</span><b>{v.title}</b><small>{v.detail}</small>
        <ArrowUpRight/>
      </button>
      {v.missing&&<button title={'查找题录 '+v.missing} onClick={()=>lookup(v.missing!)}><BookOpenCheck/>查题录</button>}
    </div>)}
    {total>rows.length&&<p>先列出 {rows.length} 处，修改后自动更新。</p>}
    {proof&&!stale&&<button className="proofReturn" onClick={choose}><FileText/>回到编译稿</button>}
    <footer>本机检查常用命令、成对符号、标签与引用键。最终分页和排版以编译结果为准。</footer>
 </div>
}
