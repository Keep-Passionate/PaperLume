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
