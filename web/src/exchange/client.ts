import type { ImportEntry, Note, Paper } from '../types'
import type { ExportFormat } from './export'

export type ExchangeRequest =
  | { action: 'parse'; text: string; filename: string }
  | { action: 'export'; format: ExportFormat; papers: Paper[]; notes: Note[] }

// A short-lived worker keeps the main bundle and the library view independent of the parsers.
// It also releases all memory held by the RDF graph when a batch finishes.
function run<T>(request: ExchangeRequest): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    function fail() {
      worker.terminate()
      reject(new Error('书目转换未完成，请检查文件或分批处理。'))
    }
    worker.onerror = fail
    worker.onmessageerror = fail
    worker.onmessage = event => {
      worker.terminate()
      if (event.data.error) reject(new Error(event.data.error))
      else resolve(event.data.value)
    }
    try { worker.postMessage(request) }
    catch { fail() }
  })
}

export function parseInWorker(text: string, filename: string): Promise<ImportEntry[]> {
  return run({ action: 'parse', text, filename })
}

export function exportInWorker(format: ExportFormat, papers: Paper[], notes: Note[]): Promise<string> {
  return run({ action: 'export', format, papers, notes: format === 'md' ? notes : [] })
}
