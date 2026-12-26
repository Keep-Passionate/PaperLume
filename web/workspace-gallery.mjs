/** Generate public screenshots using only synthetic test projects. */
import {launch} from './desktop-test.mjs'
import {installation,invoke} from '../tools/paperlume.mjs'
import assert from 'node:assert/strict'

const profile='atlas-'+Date.now()
process.env.PAPERLUME_TEST_PROFILE=profile
const target=installation(profile)
const {pg,shots,finish}=await launch('atlas')
pg.setDefaultTimeout(15000)
const call=async(action,args={})=>{
 const result=await invoke(target,action,args,true)
 assert(result.ok,result.error)
 return result.data
}
const snap=async name=>{
 await pg.locator('.labDraft .texButton').waitFor()
 await pg.locator('.plate[data-ready]').waitFor()
 await pg.mouse.move(20,20)
 await pg.waitForTimeout(700)
 await shots(name)
}
const study=String.raw`A highlight points to a passage. What does it tell us about the argument it supports? We follow the links from a claim to the pages a reader marked.

\subsection{Evidence coverage}

We trace a set of claims $C$ back to a collection of pages $P$. Let $P_c$ be the pages that contain direct support for a claim $c$.

\begin{equation}
  R(C,P) = \frac{1}{|C|} \sum_{c \in C} \mathbf{1}[P_c \ne \emptyset].
\end{equation}

For two reading sessions $A$ and $B$, we can also measure how often the chosen pages overlap.

\[
 J(A,B) = \frac{|A \cap B|}{|A \cup B|}
\]

\textbf{Interpretation.} Coverage measures whether a source can be found. Readers still need to check that the passage supports the wording of each claim.`
try {
 await pg.setViewportSize({width:1440,height:930})
 assert.equal((await call('projects')).projects.length,0)
 const ids=await pg.evaluate(async()=>{
   const call=(op,args={})=>new Promise((resolve,reject)=>{
     const id=crypto.randomUUID(),api=window.chrome.webview
     function recv({data}){
       if(data.id!==id)return
       api.removeEventListener('message',recv)
       if(data.error)reject(Error(data.error));else resolve(data.result)
     }
     api.addEventListener('message',recv)
     api.postMessage({id,op,args})
   })
   const meta=[
    ['Margin Notes','Following links from the page to a claim','沿着页边批注，回到论点的出处','Reading Guide'],
    ['Open Atlas','Navigating a digital collection','读者如何穿过一座数字档案馆？','Archives'],
    ['Quiet Hours','Mapping attention in reading rooms','阅读室里的光线、座位与注意力','Library Studies'],
    ['Paper Trail','Linking diagrams to annotated sources','为每张图保留一条可追溯的证据链','Field Notes'],
    ['Field Guide','A study of botanical illustrations','图谱中的物候线索与注记','Botany'],
    ['Ink & Light','Legibility in printed field notes','手写标本卡的文字与图像如何对读？','Design Studies']
   ]
   const ids=[],catalog={}
   for(const [i,[code,title,subtitle,venue]] of meta.entries()){
     const entry={title,authors:'PaperLume',venue,year:i<2?'2026':'2025',tags:['档案阅读'],collections:[]}
     const id=i===0?(await call('sample')).results[0].id:(await call('addEntry',{entry})).id
     if(!i)await call('update',{id,patch:entry})
     ids.push(id)
     catalog[id]={code,rank:i+1,url:'',edition:'',provenance:'演示书目',focus:[],jumps:[],headline:subtitle,subtitle}
   }
   await call('setting',{key:'graph.catalog',value:JSON.stringify(catalog)})
   return ids
 })
 const projects=[
  ['margins','Marginalia','一段批注如何连接页边的原文和论文里的论点？','orbit',ids],
  ['herbarium','植物图谱','如何从笔记与手绘图谱中，重构一座花园的四季？','ridge',[ids[4],ids[5],ids[1],ids[0],ids[3]]]
 ]
 for(const [project,title,focus,style,papers] of projects){
  await call('project',{project,title,focus,style,create:true,activate:project==='margins'})
  await call('shelf',{project,papers,position:1})
  const prefix=project==='margins'?'页边批注':'图谱注记'
  await call('write',{project,ticket:project+'-draft',mode:'create',title:title+' · 研究方法',heading:'Tracing a Claim to Its Source',sectionKind:'method',text:study})
  const labels=[['decision','保留原页和出处'],['task','核对第三节的两个引用'],['note',prefix+'里的时间线索']]
  for(const [i,[kind,text]] of labels.entries())await call('material',{project,ticket:project+'-'+i,kind,title:text,body:prefix+' · '+text})
 }
 await pg.reload()
 await snap('home')
 await pg.locator('.labTabs button[aria-pressed]').nth(1).click()
 await pg.locator('.labLead h1').filter({hasText:'植物图谱'}).waitFor()
 await pg.getByRole('button',{name:'切换至素白',exact:true}).click()
 await snap('light')
 await pg.locator('.labTabs button[aria-pressed]').nth(0).click()
 await pg.locator('.labDraft b').filter({hasText:'Marginalia'}).waitFor()
 await pg.locator('.labDraft .texButton').click()
 await pg.locator('.quickMath .katex').first().waitFor()
 await pg.mouse.move(20,20)
 await pg.waitForTimeout(550)
 await shots('typeset')
 console.log('Synthetic workspace and typesetting gallery ready')
} catch(e){await shots('failure').catch(()=>{});throw e} finally{await finish()}
