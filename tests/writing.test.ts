import {describe,it,expect} from 'vitest'
import {appliesTo,hydrate,makeInput,markdown,newDraft,newSection,pdfOf,targetFor,withOutline,wordCount} from '../web/src/writing/document'
import type {Article,Material} from '../web/src/writing/document'

const section=(text:string)=>({...newSection('实验设计'),text})
const part=(text:string,at:number)=>targetFor(section(text),at,at,'sentence').passage
describe('Selection inside a manuscript',()=>{
 it.each([
  ['第一句。第二句。',3,'第一句。'],
  ['第一句。第二句。',4,'第二句。'],
  ['实验一。 “第二轮？” 随后复核。',8,'“第二轮？”'],
  ['A test.  Next step.',8,'A test.'],
  ['A test.  Next step.',9,'Next step.'],
  ['Use variable x. Compare both.',17,'Compare both.'],
  ['We test method A. We then compare.',23,'We then compare.'],
  ['A. Smith et al. report 2.34%. We test.',18,'A. Smith et al. report 2.34%.'],
  ['Fig. 2 lists examples, e.g. text. Done.',30,'Fig. 2 lists examples, e.g. text.'],
  ['“A test.” More work.',13,'More work.'],
  ['\n\nabc\n',0,''],['\n\nabc\n',1,''],['\n\nabc\n',5,'abc'],['\n\nabc\n',6,''],
  ['A sentence.\n \nOne.',12,''],['A sentence.\n \nOne.',14,'One.'],
  ['  首句。  末句。   ',0,'首句。'],['  首句。  末句。   ',13,'末句。']
 ])('locates a sentence in %s at %d',(text,at,expected)=>expect(part(text,at)).toBe(expected))
 it('trims explicitly selected whitespace and preserves the text around it',()=>{
  const s=section(' A.\n  中英混排。  \nThird line.')
  const t=targetFor(s,3,13,'paragraph')
  expect(t.passage).toBe('中英混排。')
  expect(s.text.slice(0,t.start)+'替换。'+s.text.slice(t.end)).toBe(' A.\n  替换。  \nThird line.')
  expect(targetFor(s,7,7,'paragraph').passage).toBe('中英混排。')
 })
 it('invalidates old suggestions after nearby edits or a chapter switch',()=>{
  const s=section('One. Two. Three.')
  const t=targetFor(s,5,5,'sentence')
  expect(appliesTo(s,t)).toBe(true)
  expect(appliesTo({...s,text:'New. Two. Three.'},t)).toBe(false)
  expect(appliesTo(section(s.text),t)).toBe(false)
  expect(appliesTo(undefined,t)).toBe(false)
 })
})
const article:Article={key:'2024.acl-long.1',authors:'Example',title:'Example',venue:'ACL 2024',page:2,localId:'internal',move:'setup',excerpt:'A public snippet.'}
const material:Material={id:'abc',name:'private-notes.md',kind:'git',text:'An experimental plan.',link:'https://example.org/repo',commit:'abcd'}
describe('Writing privacy and draft integrity',()=>{
 it('does not send project identifiers, surrounding prose, or unchecked sources',()=>{
  const d=newDraft()
  d.examples=[article];d.materials=[material];d.sections[0].text='Secret. Test. Private.'
  const target=targetFor(d.sections[0],8,8,'sentence')
  const {input}=makeInput(d,target,'sentence',[],[])
  expect(input).not.toMatch(/internal|public snippet|plan|Secret|Private|example.org/)
  const selected=makeInput(d,target,'sentence',[article],[material])
  expect(selected.input).not.toMatch(/internal|private-notes|example.org|abcd|Secret|Private/)
  expect(selected.data.materials).toEqual([{id:'M1',text:material.text}])
  expect(selected.data.examples[0].id).toBe('P1')
 })
 it('keeps filled chapters and updates the outline without changing their IDs',()=>{
  const d=newDraft()
  d.sections[2].text='A paragraph.'
  const patched=withOutline(d,[{heading:'方法',goal:'State the algorithm.'}])
  expect(patched.sections[0]).toEqual(d.sections[2])
  expect(patched.sections[1].kind).toBe('method')
  expect(patched.active).toBe(patched.sections[1].id)
  expect(d.sections.length).toBe(8)
 })
 it('restores the default effort and active chapter for legacy drafts',()=>{
  const d=hydrate('a',JSON.stringify({effort:'unknown',active:'deleted',sections:[]}))
  expect(d.effort).toBe('max')
  expect(d.active).toBe('brief')
  expect(d.sections.length).toBe(8)
 })
 it('builds a linked bibliography without exporting unused materials',()=>{
  const d=newDraft()
  d.citations=[article];d.materials=[material]
  expect(pdfOf(article)).toBe('https://aclanthology.org/2024.acl-long.1.pdf#page=2')
  expect(markdown(d)).toContain('https://aclanthology.org/2024.acl-long.1/')
  expect(markdown(d)).not.toMatch(/experimental plan|private-notes/)
  expect(wordCount('中文 multi-hop 1.25')).toBe(4)
 })
})

import {wordDiff} from '../web/src/lab/wordDiff'

describe('Word-level review',()=>{
 it('round trips English, CJK, markup, emoji, citations and long unmatched sequences',()=>{
   for(const [original,changed] of [
     ['A passage is selected.','A passage was selected.'],
     ['检索了十篇，但只保留了两句。','检索了十篇，抽取了三句，保留了两句。'],
     ['The result \\cite{original}.','The result \\cite{updated}.'],
     ['','An insert'],['Delete',''],['same','same'],['💡 e\u0301','Idea\n💡'],
     ['start '+'a '.repeat(3200)+'end','start '+'b '.repeat(3200)+'end']
   ]){
     const tokens=wordDiff(original,changed)
     expect(tokens.filter(v=>v.change!=='add').map(v=>v.text).join('')).toBe(original)
     expect(tokens.filter(v=>v.change!=='remove').map(v=>v.text).join('')).toBe(changed)
     expect(tokens.filter(v=>!v.text)).toHaveLength(0)
   }
 })
})
