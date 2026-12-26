import {expect,it} from '../web/node_modules/vitest'
import {groupPapers,mergeFields,saveCurrent} from '../web/src/graphScope'
import type {Paper} from '../web/src/types'

it('keeps shelf order, drops removed material and includes shared papers once',()=>{
 const papers=['c','b','a'].map(id=>({id} as Paper))
 const g=groupPapers(papers,[
  {project:'one',paper:'a'},{project:'one',paper:'b'},{project:'two',paper:'b'},
  {project:'two',paper:'c'},{project:'one',paper:'deleted'}
 ])
 expect(g.get('*')).toBe(papers)
 expect(g.get('one')?.map(t=>t.id)).toEqual(['a','b'])
 expect(g.get('&')?.map(t=>t.id)).toEqual(['b'])
})
it('preserves a simultaneous import on an untouched field',()=>{
 const merged=mergeFields({a:'a'},{a:'a',b:'fallback'},{a:'a',b:'imported'},{a:'typed',b:'fallback'})
 expect(merged).toEqual({fields:{a:'typed',b:'imported'},conflicts:[]})
})
it('reports genuine conflicts and keeps the other contribution intact',()=>{
 const merged=mergeFields({},{a:'',b:''},{a:'synchronized'},{a:'typed',b:'mine'})
 expect(merged.conflicts).toEqual([{name:'a',live:'synchronized',mine:'typed'}])
 expect(merged.fields).toEqual({a:'synchronized',b:'mine'})
})
it('distinguishes an empty value from an unedited hint',()=>{
 expect(mergeFields({},{a:'fallback'},{},{a:''}).fields).toEqual({a:''})
 expect(mergeFields({},{a:'fallback'},{},{a:'fallback'}).fields).toEqual({})
})
it('retries a rejected write on a fresh snapshot, keeping both new links',async()=>{
 let raw='["previous"]'
 const result=await saveCurrent(async()=>raw,async(expected,next)=>{
   if(raw==='["previous"]')raw='["previous","added while editing"]'
   if(expected!==raw)return false
   raw=next
   return true
 },[] as string[],values=>[...values,'mine'])
 expect(result).toEqual(['previous','added while editing','mine'])
 expect(JSON.parse(raw)).toEqual(result)
})
it('stops after repeated conflicts and preserves the editor',async()=>{
 let count=0
 await expect(saveCurrent(async()=>'[]',async()=>{count++;return false},[],e=>e)).rejects.toThrow('保留编辑')
 expect(count).toBe(5)
})

import {neighborhood,arc} from '../web/src/lab/neighbors'
import type {Edge} from '../web/src/catalog'
it('builds a scoped constellation without drawing speculative citations',()=>{
 const link=(from:string,to:string,kind:'cite'|'compare',origin:Edge['origin']='manual'):Edge=>({from,to,kind,origin,basis:''})
 const rows=['a','b','c','d','e','f'].map(id=>({id,hasPdf:true} as Paper))
 const all=[link('a','b','compare'),link('a','b','cite'),link('a','f','cite','candidate'),
    link('e','a','cite'),link('a','c','cite'),link('d','not-local','compare')]
 const {pins,connections}=neighborhood(rows,all,'a')
 expect(pins.map(entry=>entry.id)).toEqual(['a','b','c','e'])
 expect(connections).toHaveLength(3)
 expect(connections.every(e=>e.kind==='cite')).toBe(true)
 expect(neighborhood(rows,all,'f').connections.some(e=>e.from==='f'||e.to==='f')).toBe(false)
 expect(neighborhood([],all,'f')).toEqual({pins:[],connections:[]})
 expect(arc([12,50],[55,80],.1)).not.toContain('NaN')
})

import {lineChanges,contextRows} from '../web/src/lab/lineChanges'
it('preserves both file revisions and their physical line numbers during a bounded comparison',()=>{
 const large=Array.from({length:6000},(_,i)=>'line '+i)
 for(const [a,b] of [['',''],['one',''],['','one'],['A\nB\nC','A\nB\n\nC'],['x\nx\nC\n','x\nC\nx\n'],
   [large.join('\n'),large.map((l,i)=>i%201===0?'change '+i:l).join('\n')],
   [large.map(()=> 'old').join('\n'),large.map(()=>'new').join('\n')]]){
   const rows=lineChanges(a,b)
   for(const [key,text] of [['before',a],['after',b]] as const){
      const view=rows.filter(r=>r[key]>0)
      expect(view.map(r=>r.text).join('\n')).toEqual(text)
      expect(view.every((r,i)=>r[key]===i+1)).toBe(true)
   }
   const cut=contextRows(rows)
   expect(cut.reduce((n,r)=>n+('hidden' in r?r.hidden:1),0)).toBe(rows.length)
   expect(cut.filter(r=>!('hidden' in r)&&(!r.before||!r.after))).toEqual(rows.filter(r=>!r.before||!r.after))
 }
 const a=large.join('\n'),b=large.map((v,i)=>i===3310?'revision':v).join('\n')
 expect(contextRows(lineChanges(a,b))).toHaveLength(10)
})

import {paragraphPairs,paragraphAt,readingBands} from '../web/src/paragraphPairs'
it('chooses corresponding paragraphs only at unambiguous boundaries',()=>{
 const text='1. Results\n\nAn accuracy score.\n\nOne more score.'
 const pairs=paragraphPairs(text,'1. 结果\r\n\r\n准确率。\r\n\r\n另一种分数。')
 expect(pairs.map(p=>p.output)).toEqual(['1. 结果','准确率。','另一种分数。'])
 expect(paragraphPairs(text,'全部译文合并为一段。')).toHaveLength(0)
 expect(paragraphPairs(text,'2. 结果\n\n准确率。\n\n另一种分数。')).toHaveLength(0)
 expect(paragraphPairs(text,'1. 结果\n准确率。\n另一种分数。')).toHaveLength(3)
 expect(paragraphPairs('3\n\nHello','4\n\n你好')).toHaveLength(0)
 expect(paragraphAt(pairs,'accuracy  score')).toBe(1)
 expect(paragraphAt(pairs,'score.')).toBe(-1)
 expect(paragraphAt(pairs,'an')).toBe(-1)
})

it('folds dense short labels for reading without offsetting the paragraph mapping',()=>{
 const run=Array.from({length:10},(_,i)=>'Token '+i)
 const source=[...run,'Figure 2. A process.',...run,'This sentence describes a finding.',...run,'3.5 Hypotheses',...run]
 const rows=source.map(t=>({source:t,output:t}))
 const bands=readingBands(rows)
 expect(bands.flatMap(t=>rows.slice(t.start,t.end))).toEqual(rows)
 expect(bands.filter(t=>t.fold).map(t=>t.start)).toEqual([0,11,22,33])
 expect(readingBands(rows.slice(0,4))).toEqual([{start:0,end:4,fold:false}])
 expect(readingBands(Array.from({length:7},()=>({source:'本段是完整的句子。',output:''}))).some(t=>t.fold)).toBe(false)
 expect(readingBands([])).toEqual([])
})

import {closestPaper,comparisonLink,localLinks} from '../web/src/lab/pair'
import type {Edge} from '../web/src/catalog'
const aa='a'.repeat(32),bb='b'.repeat(32),cc='c'.repeat(32)
const shelf=[aa,bb,cc].map(id=>({id,pages:6,hasPdf:true} as Paper))
const entries=new Map(shelf.map(t=>[t.id,t]))
it('makes one local round trip for a pair and keeps both physical pages',()=>{
 const url=comparisonLink('atlas',aa,3,bb,4)
 const output=localLinks('前 '+url+'。','atlas',entries)
 expect(output).toEqual(['前 ',{item:shelf[0],page:3,other:shelf[1],otherPage:4},'。'])
 const scoped='paperlume://project/atlas/paper/'+aa+'?page=4'
 expect(localLinks(scoped,'atlas',entries)[1]).toMatchObject({item:shelf[0],page:4})
 expect(localLinks(scoped,'other',entries)).toEqual([scoped])
})
it('keeps malformed, missing and out-of-project comparison links inert',()=>{
 const url=comparisonLink('atlas',aa,3,bb,4)
 for(const s of [url.replace('atlas','other'),url.replace(bb,aa),url.replace(bb,'0'.repeat(32)),url+'?go',url+'5',url.replace('/3/','/0/'),url.replace('project/atlas/','')])
   expect(localLinks(s,'atlas',entries)).toEqual([s])
 const unavailable=new Map(entries)
 unavailable.set(aa,{...shelf[0],hasPdf:false})
 expect(localLinks(url,'atlas',unavailable)).toEqual([url])
})
it('prefers checked citations and excludes unconfirmed candidates and foreign papers',()=>{
 const edge=(to:string,origin:string)=>({kind:'cite',from:aa,to,origin} as Edge)
 expect(closestPaper(aa,shelf,[edge(bb,'candidate'),edge('other','verified'),edge(cc,'verified')])?.id).toBe(cc)
 expect(closestPaper(aa,shelf.filter(t=>t.id!==cc),[edge(cc,'verified')])?.id).toBe(bb)
 expect(closestPaper(aa,shelf.slice(0,1),[])).toBeUndefined()
})
