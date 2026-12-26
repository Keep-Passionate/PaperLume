import { describe, expect, test } from 'vitest'
import { exportBibliography, parseBibliography } from '../web/src/exchange'
import { relativePdf } from '../web/src/exchange/fields'
import type { Note, Paper } from '../web/src/types'

const paper: Paper = {
  id: 'p1', title: 'A/B & QA: 模型_1 #3 (75%)', authors: '李明; Zoë Dupont; J. S. Doe',
  venue: 'Journal of Example Articles', year: '2025', doi: '10.1234/x_(3)', arxiv: '2501.00001v3',
  abstract: 'Good results. $1, {} x~y ^ & \\ on 2 < 3 > 1.', tags: ['算法', 'test'],
  collections: ['研究 / 模型'], addedAt: '', openedAt: '', deletedAt: '', page: 1, pages: 4,
  status: 'reading', starred: false, hasPdf: true,
}
const note: Note = {
  id: 'n1', paperId: 'p1', page: 3, text: 'First line.\nSecond line.', color: 'amber',
  comment: '私人笔记', rects: [], createdAt: '2026-01-01',
}

describe('出入互转', () => {
  for (const format of ['bib', 'ris', 'json'] as const) {
    test(format + ' 保留书目字段且不附带用户的私人批注', () => {
      const output = exportBibliography(format, [paper], [note])
      expect(output).not.toContain(note.comment)
      const items = parseBibliography(output, '试验.' + format)
      expect(items).toHaveLength(1)
      expect(items[0]).toEqual({
        title: paper.title, authors: paper.authors, venue: paper.venue, year: paper.year, doi: paper.doi,
        arxiv: paper.arxiv, tags: paper.tags, abstract: paper.abstract,
        collections: format === 'json' ? paper.collections : [],
      })
    })
  }
  test('相同的作者年份标题生成不同的引文键', () => {
    const input = [paper, { ...paper, id: 'p2' }]
    const json = JSON.parse(exportBibliography('json', input, []))
    expect(json[0].id).not.toEqual(json[1].id)
    const keys = [...exportBibliography('bib', input, []).matchAll(/@article\{([^,]+)/g)].map(match => match[1])
    expect(new Set(keys).size).toEqual(2)
  })
  test('Markdown 只选中当前论文的批注，按页排序，保留引文链接', () => {
    const notes = [note, { ...note, page: 2 }, { ...note, paperId: 'other', comment: '不应出现' }]
    const output = exportBibliography('md', [paper], notes)
    expect(output).toContain(note.comment)
    expect(output).toContain('https://doi.org/10.1234/x_%283%29')
    expect(output).toContain('https://arxiv.org/abs/2501.00001v3')
    expect(output).toContain('> First line.  \n> Second line.')
    expect(output.indexOf('第 2 页')).toBeLessThan(output.indexOf('第 3 页'))
    expect(output).not.toContain('不应出现')
    expect(notes[0].page).toBe(3)
  })
})

describe('导入兼容性', () => {
  test('只有 DOI 或 arXiv 编号的记录用标识占位', () => {
    const input = [{ DOI: '10.1234/example' }, { URL: 'https://arxiv.org/abs/2501.00001' }, {}]
    expect(parseBibliography(JSON.stringify(input), 'refs.csljson').map(item => item.title))
      .toEqual(['10.1234/example', '2501.00001'])
  })
  test('Zotero CSL JSON 的日期、粒度不一的人名、标题标记及标签', () => {
    const input = [{
      title: 'A <i>better</i> article &amp; note', author: [
        { family: '张', given: '三' }, { family: 'Meer', given: 'Jan', 'non-dropping-particle': 'van der' },
        { literal: 'Example Org.' },
      ], keyword: '第一；第二, 第三', 'container-title': '示例', DOI: 'https://doi.org/10.1000/xyz',
      issued: { 'date-parts': [[2024, 5, 4]] }, URL: 'https://arxiv.org/pdf/2401.01234.pdf',
      note: '<p>示例一</p><p>示例二</p>',
    }]
    expect(parseBibliography('\ufeff' + JSON.stringify(input), 'refs.json')[0]).toEqual({
      title: 'A better article & note', authors: '张三; Jan van der Meer; Example Org.', venue: '示例',
      year: '2024', doi: '10.1000/xyz', arxiv: '2401.01234', abstract: '', tags: ['第一', '第二', '第三'],
      collections: [], notes: ['示例一\n示例二'],
    })
  })
  test('带 data 包装的 Zotero JSON 项目过滤附件、笔记及非作者角色', () => {
    const input = [
      { data: { title: 'entry', date: 'March 2021', itemType: 'journalArticle', creators: [
        { firstName: 'Anne', lastName: 'Smith', creatorType: 'author' }, { name: 'Editor', creatorType: 'editor' },
      ], tags: [{ tag: 'NLP' }] } },
      { data: { itemType: 'attachment', title: 'PDF' } },
      { itemType: 'note', title: 'note' },
    ]
    const items = parseBibliography(JSON.stringify(input), 'refs.json')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ authors: 'Anne Smith', year: '2021', tags: ['NLP'] })
  })
  test('RIS 多行、重复字段、非标准缺失的末行及旧版 arXiv 编号', () => {
    const ris = [
      'TY  - CONF', 'T1  - 山水画', 'Y1  - 1999/01', 'A1  - 李, 明', 'A1  - Doe, Jane', 'AB  - 一篇',
      '      论文', 'KW  - AI', 'KW  - 中文', 'L1  - files/31/a file.pdf', 'N1  - <p>笔记</p>', 'ER  - ',
      'TY  - JOUR', 'TI  - Legacy', 'UR  - https://arxiv.org/abs/hep-th/9901001v2',
    ].join('\r\n')
    const out = parseBibliography(ris, 'file.ris')
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ authors: '李明; Jane Doe', year: '1999', tags: ['AI', '中文'],
      abstract: '一篇 论文', attachment: 'files/31/a file.pdf', notes: ['笔记'] })
    expect(out[1].arxiv).toBe('hep-th/9901001v2')
  })
  test('BibTeX 拼接、宏、转义、嵌套、机构名、相对文件、交叉引用', () => {
    const bib = [
      '% @article{ignored, title={No}}',
      '@string{dept = "NLP "}', '@comment{ignored {nested}}',
      '@inproceedings(key, author={Garc{\\\'i}a, Ana and {Math and Science, Inc.} and {张三}},',
      '  title=dept # {{ABC}: \\textit{Examples} \\& 试验},', '  crossref="parent",',
      '  eprint={2408.02468}, archivePrefix="arXiv",', '  file={Full Text:files/41/a%20file.pdf:application/pdf})',
      '@proceedings{parent, title={Proceedings}, year=2024}',
    ].join('\n')
    const results = parseBibliography(bib, 'refs.bib')
    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({
      title: 'NLP ABC: Examples & 试验', authors: 'Ana García; Math and Science, Inc.; 张三',
      venue: 'Proceedings', year: '2024', arxiv: '2408.02468', attachment: 'files/41/a file.pdf',
    })
  })
})

const rdfStart = '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" ' +
  'xmlns:z="http://www.zotero.org/namespaces/export#" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
  'xmlns:terms="http://purl.org/dc/terms/" xmlns:lnk="http://purl.org/rss/1.0/modules/link/" ' +
  'xmlns:b="http://purl.org/net/biblio#" xmlns:foaf="http://xmlns.com/foaf/0.1/">'

describe('Zotero RDF 图关系', () => {
  test('容器 DOI、引用、嵌套分类、页外笔记、自动标签与多个附件', () => {
    const rdf = rdfStart + [
      '<z:Collection rdf:about="#c1"><dc:title>归档</dc:title><terms:hasPart rdf:resource="#c2"/></z:Collection>',
      '<z:Collection rdf:about="#c2"><dc:title>NLP</dc:title><terms:hasPart rdf:resource="#x"/></z:Collection>',
      '<b:Article rdf:about="#x"><z:itemType>journalArticle</z:itemType><dc:title>标题</dc:title>',
      '<b:authors><rdf:Seq><rdf:li><foaf:Person><foaf:surname>王</foaf:surname><foaf:givenName>五</foaf:givenName>',
      '</foaf:Person></rdf:li><rdf:li rdf:nodeID="person"/></rdf:Seq></b:authors>',
      '<terms:isPartOf><b:Journal><dc:title>Venue</dc:title><dc:identifier>DOI 10.1234/xyz</dc:identifier>',
      '</b:Journal></terms:isPartOf>',
      '<dc:identifier><terms:URI><rdf:value>https://arxiv.org/abs/2401.01234</rdf:value></terms:URI></dc:identifier>',
      '<dc:date>2024-01</dc:date><dc:subject>AI</dc:subject><dc:subject><z:AutomaticTag><rdf:value>自动标注</rdf:value></z:AutomaticTag></dc:subject>',
      '<terms:isReferencedBy rdf:resource="#note"/><lnk:link rdf:resource="#a"/><lnk:link rdf:resource="#b"/>',
      '<dc:relation rdf:resource="#ref"/></b:Article>',
      '<rdf:Description rdf:nodeID="person"><foaf:surname>Doe</foaf:surname><foaf:givenName>Jane</foaf:givenName></rdf:Description>',
      '<z:Attachment rdf:about="#a"><z:path rdf:resource="files/21/ABC%20d.pdf"/></z:Attachment>',
      '<z:Attachment rdf:about="#b"><z:path rdf:resource="files/22/Appendix.pdf"/></z:Attachment>',
      '<b:Memo rdf:about="#note"><rdf:value>&lt;p&gt;重要&lt;/p&gt;</rdf:value></b:Memo>',
      '<rdf:Description rdf:about="#ref"><z:itemType>conferencePaper</z:itemType><dc:title>文献乙</dc:title></rdf:Description>',
      '</rdf:RDF>',
    ].join('')
    const items = parseBibliography(rdf, 'refs.rdf')
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      title: '标题', authors: '王五; Jane Doe', venue: 'Venue', year: '2024', doi: '10.1234/xyz', arxiv: '2401.01234',
      tags: ['AI', '自动标注'], collections: ['归档 / NLP'], attachment: 'files/21/ABC d.pdf',
      notes: ['重要', '相关文献\n文献乙', '其他 PDF 附件\nfiles/22/Appendix.pdf'],
    })
    expect(items[1].title).toBe('文献乙')
  })
  test('内嵌条目、分类循环与独立附件', () => {
    const rdf = rdfStart +
      '<z:Collection rdf:about="#x"><dc:title>A</dc:title><terms:hasPart rdf:resource="#x"/>' +
      '<terms:hasPart><b:Article rdf:about="#item"><dc:title>一</dc:title></b:Article></terms:hasPart></z:Collection>' +
      '<z:Attachment rdf:about="#a"><z:path rdf:resource="files/2/独立.pdf"/></z:Attachment></rdf:RDF>'
    const out = parseBibliography(rdf, 'refs.rdf')
    expect(out).toHaveLength(2)
    expect(out[0].collections).toEqual(['A'])
    expect(out[1]).toMatchObject({ title: '独立.pdf', attachment: 'files/2/独立.pdf' })
  })
})

describe('边界情况', () => {
  test('仅保留安全的相对 PDF 路径', () => {
    for (const path of ['../a.pdf', 'files/%2e%2e/a.pdf', '%252e%252e/a.pdf', '/x.pdf', '\\\\nas\\x.pdf',
      'C:\\x.pdf', 'file://a.pdf', 'https://host/x.pdf', '%00.pdf', 'a.pdf.exe', 'x/CON.pdf', 'x.pdf:X.pdf',
      'files/. /x.pdf', 'x.exe', 'file.pdf?foo.pdf']) {
      expect(relativePdf(path), path).toBe('')
    }
    expect(relativePdf('.\\files\\a  b%20c.pdf')).toBe('files/a  b c.pdf')
  })
  test('拒绝 DTD、损坏的书目、无标题或未知数据', () => {
    for (const [file, source] of [
      ['a.rdf', '<!DOCTYPE rdf:RDF [<!ENTITY x "boom">]>' + rdfStart + '</rdf:RDF>'],
      ['a.json', '[{}]'], ['a.json', '['], ['a.bib', '@Article{empty,title={broken}'],
      ['a.md', '# No'], ['a.ris', 'TY  - JOUR\nER  - '], ['a.rdf', rdfStart],
    ]) expect(() => parseBibliography(source, file)).toThrow()
  })
  test('字段无法写出额外 RIS 条目、可执行 TeX 指令或 Markdown 图片和脚本', () => {
    const bad = { ...paper, title: 'A}\nER  - \nTY  - JOUR\n\\input{bad}\\write18{x} <script>![](file://bad)' }
    expect(exportBibliography('ris', [bad], []).match(/^TY  - /gm)).toHaveLength(1)
    expect(exportBibliography('bib', [bad], [])).not.toMatch(/\\(input|write18)/)
    const markdown = exportBibliography('md', [bad], [{ ...note, comment: '[click](javascript:bad)' }])
    expect(markdown).not.toContain('<script>')
    expect(markdown).not.toContain('![](')
    expect(markdown).not.toContain('](javascript:')
  })
})
