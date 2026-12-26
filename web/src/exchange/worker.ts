import { exportBibliography, parseBibliography } from './index'
import type { ExchangeRequest } from './client'

self.onmessage = ({ data }: MessageEvent<ExchangeRequest>) => {
  try {
    const value = data.action === 'parse'
      ? parseBibliography(data.text, data.filename)
      : exportBibliography(data.format, data.papers, data.notes)
    self.postMessage({ value })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '书目数据格式错误。' })
  }
}
