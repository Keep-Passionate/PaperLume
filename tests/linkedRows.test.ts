import {describe,expect,it} from 'vitest'
import {pipeTable,readingRows} from '../web/src/linkedRows'

const join=(list:string[])=>list.join('\n\n')
const table='| 配置 | 前 | 后 |\n|---|---:|---:|\n| A | 0.1 | 0.2 |\n| B | +0.1 | 0.3 |'
const fields=['Method','A B','0.1 +0.1','0.2 0.3','Table 2: Comparison.']
const english=['A.1 Setup','Some prose.',...fields,'End of section.','A.2 Results','Conclusion.']
const chinese=['A.1 设置','正文合在一起。','A.2 结果',table,'表 2：比较。','结论。']
function conservation(a:string[],b:string[]){
 const rows=readingRows(join(a),join(b))
 const indexes=rows.flatMap(r=>r.indexes).sort((x,y)=>x-y)
 expect(indexes).toEqual(a.map((_,i)=>i))
 expect(join(rows.map(r=>r.output))).toBe(join(b))
 for(const r of rows)expect(r.source).toBe(join(r.indexes.map(i=>a[i])))
 return rows
}
describe('linked reading',()=>{
 it('groups a floating table once and retains its disjoint PDF coordinates',()=>{
   const rows=conservation(english,chinese)
   const matches=rows.filter(t=>t.kind==='table')
   expect(matches).toHaveLength(1)
   expect(matches[0]).toMatchObject({moved:true,indexes:[2,3,4,5,6],label:'表 2'})
   expect(rows.some(r=>r.indexes.includes(1)&&r.indexes.includes(7))).toBe(true)
   expect(rows.some(r=>r.kind==='group')).toBe(true)
 })
 it('rejects a changed sign, cell multiplicity, table identifier, or repeated caption',()=>{
   for(const out of [
    chinese.map(t=>t.replace('+0.1','-0.1')),chinese.map(t=>t.replace('0.3','0.2')),
    chinese.map(t=>t.replace('表 2','表 3')),[...chinese,'表 2：再次出现。'],
   ])expect(conservation(english,out).some(r=>r.kind==='table')).toBe(false)
 })
 it('keeps uncertain pages, reversed headings and passages readable without fake alignment',()=>{
   expect(conservation(['Text.','Another.'],['合并。'])[0].kind).toBe('page')
   expect(conservation(['1 Overview','2 Setup'],['2 设置','1 概览'])[0].kind).toBe('page')
   expect(conservation(['[3] reference','[4] authors'],['[4] 作者','[3] 来源'])[0].kind).toBe('page')
   expect(readingRows('one\n\ntwo','一\n\n二',false)).toMatchObject([{label:'选段对照',kind:'page'}])
   expect(readingRows('','')).toHaveLength(0)
   expect(readingRows('source','')[0].kind).toBe('page')
   expect(conservation(Array(361).fill('a'),Array(361).fill('b'))[0].kind).toBe('page')
 })
 it('preserves ordinary paragraphs and permits numbered shared landmarks',()=>{
    const rows=conservation(['1 Intro','a','b','2 Method','c'],['1 引言','合并','2 方法','对应'])
    expect(rows.map(r=>r.kind)).toEqual(['group','paragraph','paragraph'])
    expect(readingRows('1 Intro\r\n\r\nBody','1 引言\n内容')).toHaveLength(2)
 })
 it('renders only regular pipe tables and leaves ambiguous input as text',()=>{
   expect(pipeTable(table)?.[2]).toEqual(['B','+0.1','0.3'])
   for(const t of ['line | one',table.replace('---:','abc'),table.replace('0.2','a\\|b'),table.replace('| B |','| B ')])
    expect(pipeTable(t)).toBeUndefined()
 })
 it('does not discard blocks on a missing caption or asymmetric section break',()=>{
   for(let i=0;i<english.length;i++)for(let j=0;j<chinese.length;j++)
     conservation(english.filter((_,n)=>n!==i),chinese.filter((_,n)=>n!==j))
 })
})
