import type { ImportEntry } from '../types'
import { arxiv, displayName, doi, extras, line, splitKeywords, year } from './fields'

const accents: Record<string, string> = {
  "'": '\u0301', '"': '\u0308', '~': '\u0303', '^': '\u0302', '=': '\u0304',
  '\x60': '\u0300', c: '\u0327', v: '\u030c', u: '\u0306', H: '\u030b', r: '\u030a', '.': '\u0307',
}
const symbols: Record<string, string> = {
  ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł',
  textendash: '–', textemdash: '—', textless: '<', textgreater: '>', textasciitilde: '~',
  textasciicircum: '^', textbackslash: '\\', LaTeX: 'LaTeX', TeX: 'TeX',
}

// Convert common TeX formatting without ever expanding user-defined TeX commands.
function texText(input = '') {
  return line(input
    .replace(/\\(['"~^=\x60.]|[cvuHr](?![a-zA-Z]))\s*\{?([a-zA-Z])\}?/g, (_, accent, letter) =>
      (letter + accents[accent]).normalize('NFC'))
    .replace(/\\([a-zA-Z]+)(?:\{\})?|\\([^\r\n])|[{}~]/g, (token, command, special) => {
      if (special) return special
      if (command) {
        if (Object.hasOwn(symbols, command)) return symbols[command]
        if (/^(?:emph|textit|textbf|textsc|textsf|texttt|mathrm|mathbf|mathit|it|bf|rm|url|href|sub|sup|textsuperscript|textsubscript)$/.test(command)) return ''
        return token
      }
      return token === '~' ? ' ' : ''
    }))
}

function people(raw = '') {
  const parts: string[] = []
  let depth = 0, start = 0
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\') { i++; continue }
    if (raw[i] === '{') depth++
    if (raw[i] === '}') depth--
    if (!depth && /[Aa]/.test(raw[i]) && /\s/.test(raw[i - 1]) && /^and\s/i.test(raw.slice(i, i + 4))) {
      parts.push(raw.slice(start, i).trim())
      start = i + 3
    }
  }
  parts.push(raw.slice(start).trim())
  return parts.map(part => /^\{[^{}]*\}$/.test(part) ? texText(part) : displayName(texText(part)))
    .filter(Boolean).join('; ')
}

function filePaths(value = '') {
  return value.split(/(?<!\\);/).map(raw => {
    // Zotero exports "description:relative-path:application/pdf", JabRef uses "...:PDF".
    const column = raw.match(/^[^:]*:([^:]+):(?:application\/)?pdf$/i)
    return (column ? column[1] : raw).replace(/\\([;{}#%&_])/g, '$1')
  })
}

type RecordFields = Map<string, string>
function item(fields: RecordFields, all: Map<string, RecordFields>): ImportEntry {
  const parent = all.get(fields.get('crossref') || '')
  const text = (key: string) => texText(fields.get(key))
  const id = doi(text('doi'), text('url'))
  const note = text('annote') || text('annotation')
  const explicit = text('eprinttype') || text('archiveprefix')
  const eprint = !explicit || /^arxiv$/i.test(explicit) ? text('eprint') : ''
  return {
    title: text('title'),
    authors: people(fields.get('author')),
    year: year(text('year') || text('date') || parent?.get('year')),
    venue: text('journal') || text('journaltitle') || text('booktitle') || texText(parent?.get('title')) || text('publisher'),
    doi: id,
    arxiv: arxiv(eprint, text('arxiv'), text('url'), id, text('note')),
    tags: splitKeywords(text('keywords')),
    collections: [],
    abstract: text('abstract'),
    ...extras(filePaths(fields.get('file')), [note]),
  }
}

export function parseBib(source: string, keys?: string[]): ImportEntry[] {
  const all = new Map<string, RecordFields>()
  const entries: RecordFields[] = []
  const macros = new Map<string, string>()
  let pos = 0, expanded = 0

  function fail(): never {
    const row = source.slice(0, pos).split('\n').length
    throw new Error('BibTeX 第 ' + row + ' 行附近无法解析，请检查引号、括号、逗号与等号。')
  }
  function skip() {
    while (pos < source.length) {
      if (source[pos] === '%') {
        const end = source.indexOf('\n', pos)
        pos = end < 0 ? source.length : end + 1
      } else if (/\s/.test(source[pos])) pos++
      else break
    }
  }
  function token() {
    skip()
    const start = pos
    while (pos < source.length && !/[\s,=#"{}()]/.test(source[pos])) pos++
    if (pos === start) fail()
    return source.slice(start, pos)
  }
  function enclosed(open: string) {
    const start = ++pos
    let depth = 0
    const close = open === '{' ? '}' : open === '(' ? ')' : '"'
    while (pos < source.length) {
      const ch = source[pos++]
      if (ch === '\\') { pos++; continue }
      if (ch === close && depth === 0) return source.slice(start, pos - 1)
      if (ch === '{') depth++
      else if (ch === '}' && depth > 0) depth--
    }
    return fail()
  }
  function value() {
    const chunks: string[] = []
    do {
      if (source[pos] === '#') pos++
      skip()
      let part: string
      if (source[pos] === '{' || source[pos] === '"') part = enclosed(source[pos])
      else {
        const term = token()
        part = macros.get(term.toLowerCase()) ?? term
      }
      expanded += part.length
      if (expanded > 64 * 1024 * 1024) throw new Error('BibTeX 数据展开后过大，请按分类分批导出。')
      chunks.push(part)
      skip()
    } while (source[pos] === '#')
    return chunks.join('')
  }

  while (pos < source.length) {
    skip()
    if (source[pos++] !== '@') continue
    const match = source.slice(pos, pos + 50).match(/^([a-zA-Z]+)\s*([({])/)
    if (!match) continue
    pos += match[0].length - 1
    const type = match[1].toLowerCase()
    if (type === 'comment' || type === 'preamble') { enclosed(source[pos]); continue }
    const close = source[pos++] === '{' ? '}' : ')'
    skip()
    const fields: RecordFields = new Map()
    if (type !== 'string') {
      const key = source[pos] === ',' ? '' : token()
      keys?.push(key)
      if (key) all.set(key, fields)
      entries.push(fields)
      skip()
      if (source[pos] === ',') pos++
      else if (source[pos] !== close) fail()
    }
    skip()
    while (source[pos] !== close) {
      const name = token().toLowerCase()
      skip()
      if (source[pos++] !== '=') fail()
      skip()
      const content = value()
      if (type === 'string') macros.set(name, content)
      else fields.set(name, content)
      if (source[pos] === ',') pos++
      else if (source[pos] !== close) fail()
      skip()
    }
    pos++
  }
  return entries.map(fields => item(fields, all))
}
