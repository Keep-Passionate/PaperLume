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
