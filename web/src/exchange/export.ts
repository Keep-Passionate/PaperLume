import type { Note, Paper } from '../types'
import { arxiv, doi, line, year } from './fields'

export type ExportFormat = 'bib' | 'ris' | 'json' | 'md'

function authors(paper: Paper): string[] {
  return paper.authors.split(/[;；]/).map(line).filter(Boolean)
}

function keys() {
  const counts = new Map<string, number>()
  return (paper: Paper, index: number) => {
    const latin = (input: string) => input.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z0-9]/g, '')
    const surname = (authors(paper)[0] || '').split(',')[0].split(' ').at(-1) || ''
    const subject = latin(paper.title).slice(0, 12) || latin(paper.id).slice(0, 8) || String(index + 1)
    const prefix = (latin(surname).slice(0, 24) || 'paper') + year(paper.year) + subject
    const key = prefix.toLowerCase()
    const counter = (counts.get(key) || 0) + 1
    counts.set(key, counter)
    return counter === 1 ? prefix : prefix + '_' + counter
  }
}

function csl(paper: Paper, key: string) {
  const issuedYear = year(paper.year)
  const id = doi(paper.doi)
  const preprint = arxiv(paper.arxiv)
  const people = authors(paper)
  return {
    id: key,
    type: paper.venue ? 'article-journal' : 'article',
    title: line(paper.title),
    ...(people.length && { author: people.map(literal => ({ literal })) }),
    ...(issuedYear && { issued: { 'date-parts': [[Number(issuedYear)]] } }),
    ...(paper.venue && { 'container-title': line(paper.venue) }),
    ...(id && { DOI: id }),
    ...(preprint && { URL: 'https://arxiv.org/abs/' + preprint }),
    ...(paper.abstract && { abstract: line(paper.abstract) }),
    ...(paper.tags.length && { keyword: paper.tags.map(line).join(', ') }),
    ...(paper.collections.length && { categories: paper.collections.map(line) }),
    ...(paper.tags.length && { custom: { tags: paper.tags.map(line) } }),
  }
}

function tex(value: string): string {
  const special: Record<string, string> = {
    '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}',
  }
  return line(value).replace(/[\\{}#$%&_^~]/g, ch => special[ch] || '\\' + ch)
}

function bib(paper: Paper, key: string): string {
  const rows: string[] = []
  function put(label: string, escaped: string) {
    if (escaped) rows.push('  ' + label + ' = {' + escaped + '}')
  }
  // Preserve title case in BibTeX styles which downcase unprotected acronyms.
  put('title', '{' + tex(paper.title) + '}')
  put('author', authors(paper).map(a => /,|\sand\s/i.test(a) ? '{' + tex(a) + '}' : tex(a)).join(' and '))
  put('year', year(paper.year))
  put('journal', tex(paper.venue))
  put('doi', tex(doi(paper.doi)))
  const preprint = arxiv(paper.arxiv)
  if (preprint) {
    put('eprint', tex(preprint))
    put('archivePrefix', 'arXiv')
  }
  put('keywords', tex(paper.tags.join(', ')))
  put('abstract', tex(paper.abstract))
  return '@' + (paper.venue ? 'article' : 'misc') + '{' + key + ',\n' + rows.join(',\n') + '\n}'
}

function ris(paper: Paper): string {
  const rows = ['TY  - ' + (paper.venue ? 'JOUR' : 'GEN')]
  function put(key: string, value: string) {
    // Strip line breaks, including Unicode line separators, before emitting a tag.
    const clean = line(value)
    if (clean) rows.push(key + '  - ' + clean)
  }
  put('TI', paper.title)
  for (const author of authors(paper)) put('AU', author)
  put('PY', year(paper.year))
  put('JO', paper.venue)
  put('DO', doi(paper.doi))
  const preprint = arxiv(paper.arxiv)
  if (preprint) put('UR', 'https://arxiv.org/abs/' + preprint)
  for (const tag of paper.tags) put('KW', tag)
  put('AB', paper.abstract)
  return [...rows, 'ER  - '].join('\r\n')
}

function md(text: unknown): string {
  return line(text).replace(/([\\\x60*_{}[\]()#+!|~$^])/g, '\\$1')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function quote(value: string): string {
  return value.split(/\r\n?|\n/).map(s => '> ' + md(s)).join('  \n')
}

function link(value: string) {
  return value.split('/').map(piece => encodeURIComponent(piece)
    .replaceAll('(', '%28').replaceAll(')', '%29')).join('/')
}

function markdown(paper: Paper, notes: Note[]): string {
  const rows = ['# ' + md(paper.title)]
  const source = [md(paper.authors), md(paper.year), md(paper.venue)].filter(Boolean).join(' · ')
  if (source) rows.push(source)
  const id = doi(paper.doi)
  const preprint = arxiv(paper.arxiv)
  const refs = []
  if (id) refs.push('[DOI ' + md(id) + '](https://doi.org/' + link(id) + ')')
  if (preprint) refs.push('[arXiv ' + md(preprint) + '](https://arxiv.org/abs/' + link(preprint) + ')')
  if (refs.length) rows.push(refs.join(' · '))
  if (paper.collections.length) rows.push('**分类**　' + paper.collections.map(md).join(' · '))
  if (paper.tags.length) rows.push('**标签**　' + paper.tags.map(md).join(' · '))
  if (paper.abstract) rows.push('## 摘要', md(paper.abstract))
  if (notes.length) rows.push('## 阅读笔记')
  for (const note of notes.sort((a, b) => a.page - b.page || a.createdAt.localeCompare(b.createdAt))) {
    rows.push('### ' + (Number.isInteger(note.page) && note.page > 0 ? '第 ' + note.page + ' 页' : '文献笔记'))
    if (note.text) rows.push(quote(note.text))
    if (note.comment) rows.push('**批注**　' + note.comment.split(/\r\n?|\n/).map(md).join('  \n'))
  }
  return rows.join('\n\n')
}

/** Citation formats contain only bibliographic metadata. Private annotations are opt-in via Markdown. */
export function exportBibliography(format: ExportFormat, papers: Paper[], notes: Note[]): string {
  const makeKey = keys()
  switch (format) {
    case 'bib': return papers.map((p, i) => bib(p, makeKey(p, i))).join('\n\n') + '\n'
    case 'json': return JSON.stringify(papers.map((p, i) => csl(p, makeKey(p, i))), null, 2) + '\n'
    case 'ris': return papers.map(ris).join('\r\n\r\n') + '\r\n'
    case 'md': {
      const groups = new Map<string, Note[]>()
      for (const note of notes) {
        let group = groups.get(note.paperId)
        if (!group) { group = []; groups.set(note.paperId, group) }
        group.push(note)
      }
      return papers.map(p => markdown(p, groups.get(p.id) || [])).join('\n\n---\n\n') + '\n'
    }
    default: throw new Error('无法识别导出格式。')
  }
}
