import type { ImportEntry } from '../types'

/** Only accept a scalar from an external dataset. Don't stringify arbitrary JSON structures. */
export function line(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value).replace(/[\x00-\x20\x7f-\x9f\s]+/gu, ' ').trim()
}

export function unique(values: string[]): string[] {
  return [...new Set(values.map(line).filter(Boolean))]
}

export function splitKeywords(value: unknown): string[] {
  return unique(Array.isArray(value) ? value.map(line) : line(value).split(/[,;，；]/))
}

export function year(value: unknown): string {
  return line(value).match(/(?:^|\D)([12]\d{3})(?!\d)/)?.[1] ?? ''
}

export function doi(...candidates: unknown[]): string {
  for (const value of candidates) {
    const id = line(value).match(/(?:^|[\s:/])(?:doi:?\s*)?(10\.\d{4,9}\/[^\s<>"\\]+)/i)?.[1]
    if (id) return id
  }
  return ''
}

export function arxiv(...candidates: unknown[]): string {
  for (const value of candidates) {
    const id = line(value).match(/(?:^|arxiv:\s*|arxiv\.org\/(?:pdf|abs|html)\/|10\.48550\/arxiv\.)(\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(v\d+)?(?!\w)/i)
    if (id) return id[1] + (id[2] || '')
  }
  return ''
}

// Strip rich-text formatting from Zotero note strings without instantiating an HTML document.
// The return value is untrusted plain text and must never be used as HTML.
const entities: Record<string, string> = { amp: '&', gt: '>', lt: '<', nbsp: ' ', quot: '"', apos: "'" }
export function plainText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/<\/?(?:p|div|li|br|h[1-6]|tr|blockquote)\b[^<>]*>/gi, '\n')
    .replace(/<\/?(?:a|b|i|u|em|s|strong|sub|sup|small|span|img|style|script|figure|cite|ul|ol|code|pre|table|td|th|mark|del|ins|math|font)\b[^<>]*>/ig, '')
    .replace(/&(amp|gt|lt|nbsp|quot|apos|#\d{1,7}|#x[a-f\d]{1,6});/gi, (match, name: string) => {
      if (name[0] !== '#') return entities[name.toLowerCase()] || match
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : match
    })
    .split(/\r?\n/).map(line).filter(Boolean).join('\n')
}

export function person(family: unknown, given: unknown, suffix?: unknown): string {
  const last = line(family)
  const first = line(given)
  const cjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}·]+$/u
  if (cjk.test(first) && cjk.test(last)) return last + first
  return [first, last, line(suffix)].filter(Boolean).join(' ')
}

export function displayName(value: string): string {
  const parts = value.split(',').map(line)
  if (parts.length === 2) return person(parts[0], parts[1])
  if (parts.length === 3) return person(parts[0], parts[2], parts[1])
  return line(value)
}

/** Only local PDF candidates beneath the selected export's folder. The native host must
 * independently validate containment and reject links, reparse points and non-PDF content. */
export function relativePdf(path: unknown): string {
  if (typeof path !== 'string' || path.length > 4096 || /[\x00-\x1f\x7f]/.test(path)) return ''
  let normalized = path.trim()
  try { normalized = decodeURIComponent(normalized) } catch { return '' }
  normalized = normalized.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
  if (!/\.pdf$/i.test(normalized) || /[<>:"|?*\x00-\x1f\x7f]|%[\da-f]{2}/i.test(normalized)) return ''
  const parts = normalized.split('/')
  if (parts.some(piece => !piece || /[. ]$/.test(piece) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(piece))) return ''
  return normalized
}

export function extras(paths: string[], notes: string[]): Pick<ImportEntry, 'notes' | 'attachment'> {
  const [attachment, ...others] = [...new Set(paths.map(relativePdf).filter(Boolean))]
  const all = notes.filter(Boolean)
  if (others.length) all.push('其他 PDF 附件\n' + others.join('\n'))
  return {
    ...(attachment && { attachment }),
    ...(all.length && { notes: all }),
  }
}
