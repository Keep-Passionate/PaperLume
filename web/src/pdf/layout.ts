import type { CSSProperties } from 'react'
import type { Rect } from '../types'

export type Zoom = number | 'width' | 'page'
export interface Size { width:number; height:number }
export interface Box extends Size { top:number; left:number; scale:number }
export interface Layout extends Size { boxes:Box[] }
export const GAP = 18
export const clamp = (n:number, min:number, max:number) => Math.min(max, Math.max(min, n))
export const asPage = (n:number, total:number) => clamp(Math.round(n) || 1, 1, total)

// Page sizes are PDF points at scale 1, not display pixels. The first measured
// page is an estimate until each nearby page reports its own crop box.
export function layoutPages(view:Size, count:number, known:Map<number,Size>, base:Size, zoom:Zoom):Layout {
  let top = GAP, width = view.width
  const boxes:Box[] = []
  for (let page = 1; page <= count; page++) {
    const s = known.get(page) ?? base
    const fitWidth = Math.max(48, view.width - 2 * GAP) / s.width
    const scale = typeof zoom === 'number'
      ? clamp(zoom, .15, 6) * 96 / 72
      : zoom === 'page' ? Math.min(fitWidth, Math.max(48, view.height - 2 * GAP) / s.height) : fitWidth
    const w = s.width * scale, h = s.height * scale
    boxes.push({ width:w, height:h, scale, top, left:0 })
    width = Math.max(width, w + 2 * GAP)
    top += h + GAP
  }
  for (const box of boxes) box.left = (width - box.width) / 2
  return { boxes, width, height:top }
}

// Returns a one-based page index. A gap belongs to the closest page.
export function pageAt(layout:Layout, y:number) {
  let lo = 0, hi = layout.boxes.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const box = layout.boxes[mid]
    if (y < box.top + box.height + GAP / 2) hi = mid
    else lo = mid + 1
  }
  return lo + 1
}

export function currentPage(layout:Layout, top:number, height:number) {
  const page = pageAt(layout, top + GAP)
  const box = layout.boxes[page-1]
  const remains = box.top + box.height - top
  if (page < layout.boxes.length && remains < Math.min(box.height * .55, height * .45)) return page + 1
  return page
}

export function rectStyle({x,y,w,h}:Rect):CSSProperties {
  return { left:x*100+'%', top:y*100+'%', width:w*100+'%', height:h*100+'%' }
}

export function normalized(left:number, top:number, right:number, bottom:number, size:Size):Rect {
  const x = clamp(Math.min(left,right) / size.width, 0, 1)
  const y = clamp(Math.min(top,bottom) / size.height, 0, 1)
  const w = clamp(Math.max(left,right) / size.width, 0, 1) - x
  const h = clamp(Math.max(top,bottom) / size.height, 0, 1) - y
  return {x,y,w,h}
}

// Range.getClientRects() may include both a span and the same text node.
// Eliminate duplicate highlights and merge only contiguous fragments on a line.
export function collectRects(box:DOMRect, fragments:Iterable<DOMRect>):Rect[] {
  const rects:Rect[] = []
  for (const piece of fragments) {
    if (piece.width < .1 || piece.height < 1 ||
        piece.right <= box.left || piece.bottom <= box.top ||
        piece.left >= box.right || piece.top >= box.bottom) continue
    const rect = normalized(piece.left-box.left,piece.top-box.top,piece.right-box.left,piece.bottom-box.top,box)
    const prev = rects.at(-1)
    if (prev && Math.abs(prev.y-rect.y) < rect.h*.18 && Math.abs(prev.h-rect.h) < rect.h*.2 &&
        rect.x <= prev.x+prev.w+.002 && rect.x+rect.w >= prev.x-.002) {
      const left = Math.min(rect.x,prev.x)
      prev.w = Math.max(rect.x+rect.w,prev.x+prev.w) - left
      prev.x = left
    } else if (rect.w > 0 && rect.h > 0) rects.push(rect)
  }
  return rects
}
