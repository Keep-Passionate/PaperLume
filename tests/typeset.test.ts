import {describe,it,expect} from 'vitest'
import type {Paper} from '../web/src/types'
import type {Article,LocalRef} from '../web/src/writing/document'
import {newDraft,newSection} from '../web/src/writing/document'
import {citeKey,editorBody,exportURL,importTex,manuscript,manuscriptMarkdown,originOf,references,typeset} from '../web/src/tex/article'
import {citationKeys} from '../web/src/tex/syntax'
import {renderText} from '../web/src/tex/format'

function paper(key:string):LocalRef{
 return {key,paperId:'',title:'Paper & Methods '+key,authors:'One; Two',venue:'ICML',year:'2026',doi:'10.1234/'+key,arxiv:'',url:''}
}
function draft(text:string){
 const s={...newSection('Heading 1'),text}
 return {...newDraft(),sections:[s],title:'Learn 20% & write',byline:'A & B',active:s.id}
}
describe('TeX and prose can share a manuscript',()=>{
 it('protects prose while keeping literal tokens inside math and table environments',()=>{
   const sample=String.raw
   const text=sample`Rate 20% & m_n $x_i$ $$x_i$$ \url{https://example.org/a_b}
$$
x_m
$$
\begin{align}
  x_i &= \begin{cases} a_i & b\\ 0 & c\end{cases}\\
  y_i &= 2
\end{align}
\begin{tabular}{cc}
First & Second \\
\end{tabular}
c_d`
   const out=editorBody(text)
   expect(out.split('\n')).toHaveLength(text.split('\n').length)
   expect(out).toBe(text.replace('20% & m_n','20\\% \\& m\\_n').replace('c_d','c\\_d'))
 })
 it('preserves escaped dollars and adds names only to section headings',()=>{
    expect(editorBody('# Why & when\nTotal \\$1. **a_b** \\(x_i\\)'))
     .toBe('\\section{Why \\& when}\nTotal \\$1. \\textbf{a\\_b} \\(x_i\\)')
 })
 it('ignores comments and double backslashes when extracting keys',()=>{
   expect(citationKeys('10% \\citep{a,b} % \\cite{ignored}\n\\\\cite{none} \\% \\citet{c_4}')).toEqual(['a','b','c_4'])
 })
 it('keeps numbered citations stable and resolves an alias only once',()=>{
    const d=draft('Prior [1]. New \\cite{B}. Repeated \\citep{Alt_B}. Unknown \\cite{X}.')
    const old={title:'Legacy',venue:'ACL 2025',authors:'J. One',key:'2025.acl-long.1',localId:''} as Article
    d.citations=[old];d.localRefs=[paper('B'),{...paper('B'),key:'Alt_B'},paper('unused')]
    d.evidence='never-export-this'
    const refs=references(d,[],{}),result=typeset(d,[],{}),doc=manuscript(d,refs)
    expect(result.missing).toEqual(['X'])
    expect(result.order.map(r=>r.key)).toEqual(['2025.acl-long.1','B'])
    expect(result.body.match(/\\cite\{B\}/g)).toHaveLength(2)
    expect(result.bib).toContain('@inproceedings{B,')
    expect(doc.sections[0].text).toBe('Prior [1]. New [2]. Repeated [2]. Unknown \\cite{X}.')
    const md=manuscriptMarkdown(doc)
    expect(md).toContain('https://doi.org/10.1234/B')
    expect(md).toContain('https://aclanthology.org/2025.acl-long.1/')
    for(const x of [md,result.body,result.bib])expect(x).not.toMatch(/never-export-this|unused/)
    expect(d.sections[0].text).toContain('\\citep{Alt_B}')
 })
 it('works across sections with incrementally replaced text',()=>{
    const d=draft('First \\cite{a}\nLine 2')
    d.localRefs=[paper('a'),paper('b')]
    d.sections.push({...newSection('Two'),text:'Other \\cite{b}'})
    const result=typeset(d,[],{})
    expect(originOf(result.origins,result.origins[0].start+1)?.row).toBe(2)
    expect(originOf(result.origins,result.origins[1].start)?.id).toBe(d.sections[1].id)
    expect(originOf(result.origins,1)).toBeNull()
    expect(references(d,[],{}).order.length).toBe(2)
    d.sections=[{...d.sections[0],text:'Other \\cite{b}'},d.sections[1]]
    expect(references(d,[],{}).order.length).toBe(1)
 })
 it('imports an exported inline bibliography without duplication',()=>{
    const first=draft('\\cite{a,b} word')
    first.localRefs=[paper('a'),paper('b')]
    const v=typeset(first,[],{})
    const d=importTex('\\begin{document}\n'+v.body+'\n\\end{document}','draft')
    expect(d.title).toBe(first.title);expect(d.byline).toBe(first.byline)
    expect(d.sections[0].text).toBe(first.sections[0].text)
    const out=typeset(d,[],{})
    expect(out.missing).toEqual([])
    expect(out.body).toBe(v.body)
 })
 it('picks a stable key when the library has no short name',()=>{
    const p={id:'abcde',authors:'A. Example',year:'2020'} as Paper
    expect(citeKey(p,{})).toBe('Example2020abcde')
 })
 it('suppresses unsuitable links in plain document exports',()=>{
    for(const url of ['file:///C:/test','https://unknown.invalid/a','https://doi.org@x.test/name','javascript:void(0)']){
      expect(exportURL({...paper('x'),url,doi:''})).toBe('')
    }
 })
})
describe('Interactive typesetting',()=>{
 const run=(source:string)=>renderText({id:1,source,numbers:{work:3}})
 it('handles math, counted labels and references',()=>{
    const reply=run('Hello $x_i$ \\cite{work}.\n\\begin{equation}\\label{eq:1}\ny=x^2\n\\end{equation}\nSee \\eqref{eq:1}.')
    expect(reply.problems).toHaveLength(0)
    for(const token of ['katex','data-ref="work">[3]','See (1).'])expect(reply.html).toContain(token)
 })
 it('shows an editable row for missing delimiters',()=>{
    const reply=run('Test\n\\[\nx_i')
    expect(reply.problems[0]?.line).toBe(2)
 })
 it('escapes text, untrusted keys and links',()=>{
    const reply=run('<script>alert(1)</script> \\cite{"><svg onload=alert(1)>} $\\href{https://example.org}{x}$')
    expect(reply.html).not.toMatch(/<script|<svg onload|<a [^>]*href=/)
    expect(reply.html).toContain('&lt;script&gt;')
    expect(reply.problems.length).toBeGreaterThan(0)
 })
 it('generates table rows rather than leaking TeX separators',()=>{
   expect(run('\\begin{tabular}{lc}\nA & B \\\\\nC & D \\\\\n\\end{tabular}').html).toContain('<td>D</td>')
 })
})

import {candidates} from '../web/src/tex/attach'
describe('Attach BibTeX without importing private notes',()=>{
 const sample='@article{main_key,title={My title},author={Example, E},doi={10.1234/abc},annote={private-note},file={private-attachment}}\n'
 it('takes only the source metadata of referenced items',()=>{
    const result=candidates(sample+'@misc{other,title={Other}}',new Map(),[{text:'See \\cite{main_key}'}])
    expect(result.matched.map(r=>r.key)).toEqual(['main_key'])
    expect(result.matched[0]?.url).toBe('https://doi.org/10.1234/abc')
    expect(result.all).toHaveLength(2)
    expect(JSON.stringify(result)).not.toContain('private-')
 })
 it('skips contested keys, including within one file',()=>{
    const result=candidates(sample+'@misc{main_key,title={Other}}',new Map(),[])
    expect(result.all).toHaveLength(0)
    expect(result.conflict).toEqual(['main_key'])
    expect(candidates(sample,new Map([['main_key',paper('main_key')]]),[]).conflict).toEqual(['main_key'])
 })
 it('drops calls to an external bibliography when importing a stand-alone .tex',()=>{
    const result=importTex('\\section{Heading}\nSee \\cite{a}.\n\\bibliographystyle{plain}\n\\bibliography{library}','test')
    expect(result.sections[0].text).toBe('See \\cite{a}.')
 })
})

import {displayLabels,figureAt,figureText,validFigureLabel} from '../web/src/tex/figures'

describe('local figures',()=>{
 const name='abc0'.repeat(16)+'.png'
 const body=figureText(name,84,'A short caption.','fig:plot')
 it('keeps graphics adjacent to a label and uses only the canonical host',()=>{
   const inner=body.split('\n')[3]
   expect(figureAt(inner)).toEqual({percent:84,url:'https://figures.paperlume.invalid/'+name})
   expect(editorBody(body)).toBe(body)
   const result=renderText({id:1,numbers:{},source:'See Fig. \\ref{fig:plot}.\n'+body})
   expect(result.problems).toEqual([])
   expect(result.html).toContain('See Fig. 1.')
   expect(result.html).toContain('图 1')
   expect(result.html).toContain('https://figures.paperlume.invalid/'+name)
 })
 it('refuses direct file or web paths without emitting an image element',()=>{
   for(const other of ['../','https://example.org/','C:/','private/','figures/../']){
     const result=renderText({id:1,numbers:{},source:body.replace('figures/',other)})
     expect(result.html).not.toContain('<img')
     expect(result.problems.length).toBeGreaterThan(0)
   }
   for(const invalid of ['','images/','../../../x','" y="','fig:{abc}', 'fig:test%ok','图1'])expect(validFigureLabel(invalid)).toBe(false)
   for(const w of [0,9,101,92.1,NaN])expect(()=>figureText(name,w,'title','fig:plot')).toThrow()
   expect(()=>figureText('abc.png',90,'title','fig:plot')).toThrow()
 })
 it('keeps equation, table and figure counters apart',()=>{
    const lines=['\\begin{equation}\\label{a}','\\end{equation}','\\begin{equation}\\label{b}','\\end{equation}',
       ...body.split('\n'),'\\begin{table}','\\caption{Example}\\label{t}','\\end{table}']
    const {labels}=displayLabels(lines)
    expect(Object.fromEntries(labels)).toEqual({a:1,b:2,'fig:plot':1,t:1})
 })
})

import {complete,prefix} from '../web/src/tex/complete'

describe('TeX suggestions',()=>{
 const available=(text:string,at=text.length,force=false)=>{
   const token=prefix(text,at,force)
   if(!token)return []
   const draftText=draft('\\begin{equation}\n\\label{eq:test}\nx=y\n\\end{equation}')
   return complete(token,draftText.sections,new Map([['alpha',paper('alpha')],['gamma',{...paper('gamma'),paperId:'selected'}]]),new Set(['selected']))
 }
 it('keeps the caret inside empty argument slots and the active numerator selected',()=>{
   const cite=available('\\ci')[0],frac=available('We have $\\fr')[0]
   expect(cite.text).toBe('\\cite{}')
   expect(cite.left).toEqual(cite.right)
   expect(cite.text[ cite.left ]).toBe('}')
   expect(frac.text.slice(frac.left,frac.right)).toBe('a')
   expect(available('\\begin{eq')[0].text).toContain('\\end{equation}')
   expect(available('\\eqref{eq')[0].text).toBe('eq:test}')
 })
 it('prefers in-project literature and replaces only the active entry',()=>{
   const s='\\cite{other, alp,preserved}'
   const m=prefix(s,s.indexOf(',preserved'))!
   expect(s.slice(m.from,m.to)).toBe('alp')
   expect(m.close).toBe('')
   expect(available('\\cite{')[0].title).toBe('gamma')
   expect(available(s,m.to)[0].text).toBe('alpha')
   expect(available('\\cite{alp} then',9)[0].text).toBe('alpha}')
 })
 it('respects comments, natural prose and escaped line breaks',()=>{
   expect(available('中文句子')).toHaveLength(0)
   expect(available('中文句子',4,true).length).toBeGreaterThan(0)
   expect(available('\\\\frac')).toHaveLength(0)
   expect(available('% Skip \\fr')).toHaveLength(0)
   expect(available('\\fr{}',3)[0].text).toBe('\\frac')
 })
})

import {labelLocation,sectionTokens,tokenize} from '../web/src/tex/tokens'
it('keeps TeX editor offsets stable for comments, percentages, math, escapes and multiple cite keys',()=>{
 const raw='结果 20% 📖 \\cite{A, Missing} $x_t=1$ \\% % \\cite{Ignored}\n\\\\cite{AlsoIgnored}\n\\eqref{eq:name}'
 const rows=tokenize(raw,new Map([['A',true]]))
 const pick=(type:string)=>rows.filter(r=>r.role===type).map(r=>raw.slice(r.from,r.to))
 expect(pick('missing')).toEqual(['Missing'])
 expect(pick('key')).toEqual(['A'])
 expect(pick('math')).toEqual(['$x_t=1$'])
 expect(pick('comment')).toEqual(['% \\cite{Ignored}'])
 expect(rows.filter(r=>r.hit).map(r=>r.hit?.key)).toEqual(['A','Missing','eq:name'])
 expect(rows.every((r,i)=>i===0||rows[i-1].to<=r.from)).toBe(true)
})
it('finds a unique label only, with correct physical line numbers',()=>{
 const here=draft('A \\% written percent.\n\\label{eq:name}\n% \\label{eq:name}').sections[0]
 expect(labelLocation([here],'eq:name')).toEqual({id:here.id,line:2})
 expect(labelLocation([here,here],'eq:name')).toBe('duplicate')
 expect(labelLocation([here],'eq:other')).toBeUndefined()
})
it('bounds the cost of painting a very long manuscript near the caret',()=>{
 const start='Some prose here.\n'.repeat(17500)
 const rows=sectionTokens(start+'\\cite{A}',start.length,new Map([['A',true]]))
 expect(rows.find(t=>t.role==='key')?.from).toBe(start.length+6)
 expect(sectionTokens('\\ref{R}'.repeat(39000),81,new Map()).length).toBeLessThanOrEqual(600)
})

it('omits comments in the preview but keeps numeric percentages, protected URL symbols and original line numbers',()=>{
 const source='We report 40% confidence and \\% notation. % Private comment\n% \\label{fake}\n\nSee \\url{https://example.org/a%20b} \\cite{missing}'
 const preview=renderText({source,id:4,numbers:{}})
 expect(preview.html).not.toContain('Private comment')
 expect(preview.html).toContain('40% confidence and % notation.')
 expect(preview.html).toContain('https://example.org/a%20b')
 expect(preview.problems[0]?.line).toBe(4)
 expect(preview.html).toContain('data-row="4"')
 expect(editorBody(source)).toContain('% Private comment')
})

import {checkManuscript} from '../web/src/tex/checks'
import {proofTarget,sourceTarget} from '../web/src/tex/proof'

describe('manuscript checks and proof navigation',()=>{
 it('keeps a fixed layout choice in source and on re-import, with one column for existing drafts',()=>{
   expect(typeset(draft('text'),[],{}).layout).toBe('single')
   const raw='\\documentclass[10pt,a4paper,twocolumn]{article}\n\\begin{document}正文\\end{document}'
   expect(typeset(importTex(raw,'draft'),[],{}).layout).toBe('double')
   expect(typeset(importTex('%'+raw,'draft'),[],{}).layout).toBe('single')
 })
 it('resolves cites and labels across sections, preserving real lines and ignoring comments',()=>{
   const first=draft('Result \\ref{tbl:a} and \\cite{a,b}. % \\ref{ignore}\n50% \\ref{bad}\n\\$100').sections[0]
   const last={...newSection('Methods'),text:'\\begin{table*}\n\\caption{Method}\\label{tbl:a}\n\\end{table*}'}
   const check=checkManuscript([first,last],['b'])
   expect([check.links,check.citations,check.tables,check.count]).toEqual([2,2,1,2])
   expect(check.findings.map(f=>[f.row,f.detail])).toEqual([[1,'b'],[2,'bad']])
   expect(checkManuscript([first,last],[]).count).toEqual(1)
   expect(checkManuscript([first],[]).count).toEqual(2)
 })
 it('finds both duplicate labels, broken markup and unsuitable image paths',()=>{
   const first=draft('\\label{x}\n\\begin{equation}\n\\textbf{abc\n\\end{gather}').sections[0]
   const last={...newSection('Methods'),text:'\\label{x}\n\\includegraphics{sample.png}\n$x+1'}
   const {findings}=checkManuscript([first,last],[])
   expect(findings.map(v=>[v.row,v.title])).toEqual([[1,'标签重名'],[3,'缺少右花括号'],[4,'环境名称不一致'],[1,'标签重名'],[2,'请重新插入图片'],[3,'公式没有结束']])
 })
 it('restricts forward navigation to the same section and inverse to the clicked column',()=>{
   const origins=[{id:'a',name:'A',start:6,end:10},{id:'b',name:'B',start:12,end:22}]
   const left={page:1,line:10,x:.1,y:.15,w:.36,h:.025}
   const right={...left,line:12,x:.53},next={...right,page:2,line:13}
   const spots=[left,right,next]
   expect(sourceTarget(origins,spots,'b',1)?.rects[0].x).toBe(.53)
   expect(sourceTarget(origins,spots,'b',2)?.page).toBe(2)
   expect(sourceTarget(origins,[left],'b',1)).toBeUndefined()
   expect(proofTarget(origins,spots,1,.26,.16)).toBe(10)
   expect(proofTarget(origins,spots,1,.56,.16)).toBe(12)
   expect(proofTarget(origins,spots,1,.50,.16)).toBe(0)
   expect(proofTarget(origins,spots,2,.56,.16)).toBe(13)
 })
})
