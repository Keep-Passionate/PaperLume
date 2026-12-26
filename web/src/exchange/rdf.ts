import { SaxesParser } from 'saxes'
import type { ImportEntry } from '../types'
import { arxiv, doi, extras, line, person, plainText, relativePdf, unique, year } from './fields'

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'

type Node = { name: string; value: string; children: Node[]; id?: string; reference?: string }

function fields(node: Node | undefined, name: string): Node[] {
  return node?.children.filter(child => child.name === name) || []
}

function read(node: Node | undefined, ...keys: string[]): string {
  for (const key of keys) {
    const child = node?.children.find(item => item.name === key)
    const value = child && (child.reference || child.value.trim())
    if (value) return value
  }
  return ''
}

function kind(node: Node): string {
  if (node.name !== 'Description') return node.name
  return read(node, 'type').split(/[/#]/).pop() || node.name
}

// Zotero RDF has both inline objects and references to resources declared elsewhere.
// Collect a graph in a single pass and resolve references afterwards, without dereferencing URLs.
function parseGraph(source: string) {
  const parser = new SaxesParser({ xmlns: true })
  const stack: Node[] = []
  const nodes: Node[] = []
  const index = new Map<string, Node>()
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('为安全起见，RDF 不接受文档类型或实体声明。')
  parser.on('error', () => { throw new Error('Zotero RDF 文件结构有误，请检查第 ' + parser.line + ' 行。') })
  parser.on('opentag', tag => {
    if (!stack.length && (tag.local !== 'RDF' || tag.uri !== RDF)) throw new Error('请选择 Zotero RDF 导出文件。')
    if (stack.length >= 100 || nodes.length >= 900_000) throw new Error('RDF 文件过大或嵌套过深，请按分类分批导出。')
    const node: Node = { name: tag.local, value: '', children: [] }
    for (const attr of Object.values(tag.attributes)) {
      if (attr.uri === RDF) {
        if (attr.local === 'about') node.id = attr.value
        if (attr.local === 'ID') node.id = '#' + attr.value
        if (attr.local === 'resource') node.reference = attr.value
        if (attr.local === 'nodeID') {
          if (stack.length % 2) node.id = '_:' + attr.value
          else node.reference = '_:' + attr.value
        }
      } else if (attr.prefix !== 'xmlns' && attr.uri) {
        node.children.push({ name: attr.local, value: attr.value, children: [] })
      }
    }
    if (node.id) index.set(node.id, node)
    if (stack.length) stack[stack.length - 1].children.push(node)
    stack.push(node)
    nodes.push(node)
  })
  const add = (text: string) => {
    if (stack.length) stack[stack.length - 1].value += text
  }
  parser.on('text', add)
  parser.on('cdata', add)
  parser.on('closetag', () => { stack.pop() })
  parser.write(source).close()
  function target(prop: Node): Node | undefined {
    return prop.reference ? index.get(prop.reference) : prop.children[0]
  }
  function linked(node: Node | undefined, key: string): Node[] {
    return fields(node, key).map(target).filter((item): item is Node => !!item)
  }
  return { nodes, target, linked }
}

function title(node: Node | undefined): string {
  return line(plainText(read(node, 'title', 'displayTitle')))
}

function collectionMap(graph: ReturnType<typeof parseGraph>) {
  const collections = graph.nodes.filter(node => kind(node) === 'Collection')
  const parents = new Map<Node, Node>()
  const membership = new Map<Node, Node[]>()
  for (const collection of collections) {
    for (const child of graph.linked(collection, 'hasPart')) {
      if (kind(child) === 'Collection') parents.set(child, collection)
      else {
        let list = membership.get(child)
        if (!list) { list = []; membership.set(child, list) }
        list.push(collection)
      }
    }
  }
  const paths = new Map<Node, string>()
  for (const collection of collections) {
    const seen = new Set<Node>()
    const names: string[] = []
    let item: Node | undefined = collection
    while (item && !seen.has(item) && seen.size < 64) {
      seen.add(item)
      names.unshift(title(item))
      item = parents.get(item)
    }
    paths.set(collection, names.filter(Boolean).join(' / '))
  }
  return (node: Node) => unique((membership.get(node) || []).map(item => paths.get(item) || ''))
}

const paperTypes = new Set(['Article', 'Book', 'BookSection', 'Thesis', 'Document', 'Manuscript', 'Report', 'Patent', 'ConferenceProceedings'])

export function parseRDF(source: string): ImportEntry[] {
  const graph = parseGraph(source)
  const { nodes, target, linked } = graph
  const buckets = collectionMap(graph)

  function authors(node: Node): string {
    const names: string[] = []
    for (const list of linked(node, 'authors')) {
      const items = list.children.filter(n => n.name === 'li' || /^_\d+$/.test(n.name))
      for (const entry of items) {
        const individual = target(entry)
        names.push(person(read(individual, 'surname', 'familyName'), read(individual, 'givenName', 'firstName')) ||
          read(individual, 'name') || entry.value)
      }
    }
    if (!names.length) names.push(...fields(node, 'creator').map(n => n.value))
    return names.map(line).filter(Boolean).join('; ')
  }

  function tags(node: Node): string[] {
    return unique(fields(node, 'subject').map(prop => {
      const tag = target(prop)
      if (tag && kind(tag) === 'LCC') return ''
      return read(tag, 'value') || prop.value
    }))
  }

  const attachments = new Set<Node>()
  const containers = new Set<Node>()
  for (const node of nodes) {
    if (node.name === 'link' && target(node)) attachments.add(target(node)!)
    if (node.name === 'isPartOf' && target(node)) containers.add(target(node)!)
  }
  const result: ImportEntry[] = []
  for (const item of nodes) {
    const type = read(item, 'itemType')
    const role = kind(item)
    const isAttachment = role === 'Attachment' || type === 'attachment'
    if (role === 'Collection' || role === 'Memo' || type === 'note' || attachments.has(item)) continue
    if (isAttachment) {
      if (!relativePdf(read(item, 'path'))) continue
    } else if (!type && (!paperTypes.has(role) || containers.has(item))) continue
    const itemTitle = title(item) || (isAttachment ? relativePdf(read(item, 'path')).split('/').at(-1) || '' : '')

    let container = linked(item, 'isPartOf')[0]
    if (container && kind(container) === 'Part') container = linked(container, 'isPartOf')[0]
    const identifiers = [...fields(item, 'identifier'), ...fields(container, 'identifier')]
      .map(prop => read(target(prop), 'value') || prop.reference || prop.value)
    const more = read(item, 'description')
    const id = doi(read(item, 'DOI'), ...identifiers, more, item.id)
    const related = unique(linked(item, 'relation').map(title))
    const notes = linked(item, 'isReferencedBy').map(node => plainText(read(node, 'value')))
    if (related.length) notes.push('相关文献\n' + related.join('\n'))
    const files = isAttachment ? [item] : linked(item, 'link')
    result.push({
      title: itemTitle,
      authors: authors(item),
      year: year(read(item, 'date', 'issued', 'dateSubmitted')),
      venue: title(container) || read(item, 'publicationTitle', 'proceedingsTitle') || title(linked(item, 'presentedAt')[0]),
      doi: id,
      arxiv: arxiv(read(item, 'arxiv'), ...identifiers, more, id, item.id),
      tags: tags(item),
      abstract: line(plainText(read(item, 'abstract'))),
      collections: buckets(item),
      ...extras(files.map(node => read(node, 'path')), notes),
    })
  }
  return result
}
