import type { ImportEntry } from '../types'
import { arxiv, displayName, doi, extras, line, person, plainText, splitKeywords, unique, year } from './fields'

type Json = Record<string, unknown>

function object(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value == null ? [] : [value]
}

function name(value: unknown): string {
  if (typeof value === 'string') return value
  const author = object(value)
  const family = [author['non-dropping-particle'], author.family || author.lastName].map(line).filter(Boolean).join(' ')
  return line(author.literal || author.name) || person(family, author.given || author.firstName, author.suffix)
}

function parseCSLItem(value: unknown): ImportEntry {
  const wrapper = object(value)
  const item = wrapper.data ? object(wrapper.data) : wrapper
  const issued = object(item.issued)
  const issuedYear = array(array(issued['date-parts'])[0])[0] || issued.raw || issued.literal || item.issued
  const custom = object(item.custom)
  const authors = item.author ?? array(item.creators).filter(value => {
    const role = object(value).creatorType
    return !role || role === 'author'
  })
  const notes = array(item.notes).map(note => plainText(object(note).note || note))
  if (item.note) notes.push(plainText(item.note))
  const paths = array(item.attachments).map(entry => object(entry).path || object(entry).defaultPath)
    .filter((path): path is string => typeof path === 'string')
  const tagList = array(item.tags || custom.tags).map(tag => line(object(tag).tag || tag))
  const keywords = item.keyword || item.keywords
  const url = line(item.URL || item.url)
  const id = doi(item.DOI, item.doi, url, item.extra)
  const venue = item['container-title'] || item.publicationTitle || item.proceedingsTitle || item.conferenceName || item.publisher
  return {
    title: line(plainText(item.title)),
    authors: array(authors).map(name).map(line).filter(Boolean).join('; '),
    year: year(issuedYear || item.year || item.date),
    venue: line(plainText(array(venue)[0])),
    doi: id,
    arxiv: arxiv(custom.arxiv, item.arxiv, item.eprint, url, id, item.extra, item.note),
    abstract: line(plainText(item.abstract || item.abstractNote)),
    tags: tagList.length ? unique(tagList) : splitKeywords(keywords),
    collections: unique(array(custom.collections || item.categories).map(line)),
    ...extras(paths, notes),
  }
}

export function parseCSL(source: string): ImportEntry[] {
  let data: unknown
  try { data = JSON.parse(source) }
  catch { throw new Error('JSON 文件格式错误，请重新导出 UTF-8 编码的 CSL JSON。') }
  const items = array(object(data).items ?? data)
  return items.filter(value => {
    const type = object(value).itemType || object(object(value).data).itemType
    return type !== 'attachment' && type !== 'note'
  }).map(parseCSLItem)
}

type RisTags = Map<string, string[]>
function risItem(tags: RisTags): ImportEntry {
  function first(...keys: string[]) {
    for (const key of keys) {
      const item = tags.get(key)?.[0]
      if (item) return line(item)
    }
    return ''
  }
  const id = doi(first('DO'), first('UR'))
  const authors = tags.get('AU') || tags.get('A1') || []
  const keywords = tags.get('KW') || []
  return {
    title: line(plainText(first('TI', 'T1', 'CT', 'ST'))),
    authors: authors.map(displayName).filter(Boolean).join('; '),
    year: year(first('PY', 'Y1', 'DA')),
    venue: first('JO', 'JF', 'T2', 'BT', 'JA', 'J2', 'PB'),
    doi: id,
    arxiv: arxiv(first('UR'), first('AN'), id, first('N1')),
    abstract: line(plainText(first('AB', 'N2'))),
    tags: unique(keywords.flatMap(k => k.split(/[;；\n]/))),
    collections: [],
    ...extras((tags.get('L1') || []).flatMap(p => p.split('\n')), (tags.get('N1') || []).map(plainText)),
  }
}

export function parseRIS(source: string): ImportEntry[] {
  const records: ImportEntry[] = []
  let tags: RisTags = new Map()
  let current = ''
  function flush() {
    if (tags.size) records.push(risItem(tags))
    tags = new Map()
    current = ''
  }
  for (const raw of source.split(/\r\n?|\n/)) {
    const match = raw.match(/^([A-Za-z][A-Za-z\d])[ \t]{1,3}-[ \t]?(.*)$/)
    if (match) {
      current = match[1].toUpperCase()
      if (current === 'ER') { flush(); continue }
      if (current === 'TY') { flush(); current = 'TY' }
      const values = tags.get(current) || []
      values.push(match[2].trim())
      tags.set(current, values)
    } else if (raw.trim() && current) {
      const values = tags.get(current)!
      values[values.length - 1] += '\n' + raw.trim()
    }
  }
  flush()
  return records
}
