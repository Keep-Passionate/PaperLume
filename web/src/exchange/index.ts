import type { ImportEntry } from '../types'
import { parseBib } from './bib'
import { parseRDF } from './rdf'
import { parseCSL, parseRIS } from './structured'

export { exportBibliography, type ExportFormat } from './export'

export function parseBibliography(text: string, filename: string): ImportEntry[] {
  if (text.length > 64 * 1024 * 1024) throw new Error('书目文件过大，请按分类分批导出。')
  const source = text.trimStart()
  if (!source) throw new Error('书目文件为空。')
  const ext = filename.split('.').at(-1)?.toLowerCase()
  let entries: ImportEntry[]
  if (ext === 'bib' || ext === 'bibtex') entries = parseBib(source)
  else if (ext === 'ris') entries = parseRIS(source)
  else if (ext === 'rdf' || ext === 'xml' || source.startsWith('<')) entries = parseRDF(source)
  else if (ext === 'json' || ext === 'csljson' || /^[\[{]/.test(source)) entries = parseCSL(source)
  else if (/^TY\s{1,3}-/im.test(source)) entries = parseRIS(source)
  else if (/@[a-z]+\s*[{(]/i.test(source)) entries = parseBib(source)
  else throw new Error('请选择 BibTeX、RIS、CSL JSON 或 Zotero RDF 文件。')
  for (const entry of entries) entry.title ||= entry.doi || entry.arxiv
  const valid = entries.filter(entry => entry.title)
  if (valid.length === 0) throw new Error('未找到包含标题、DOI 或 arXiv 编号的文献记录，请检查导出格式。')
  return valid
}
