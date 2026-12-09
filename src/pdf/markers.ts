// Side-to-move markers on a PDF page: renders the page once and reads the marker beside each board on it
// (src/recognition/side-marker.ts does the looking).
import type { PDFPageProxy } from './pdf'
import type { MarkerReading, NormRect } from '../chess/types'
import { timed } from './scanprof'
import { findSideMarkers, toGray, type MarkerSearch } from '../recognition/side-marker'

/** About this many pixels per board square: enough for a marker a third of a square wide (see side-marker.ts). */
const SQUARE_PX = 40
/** The largest page picture made for this (a poster-sized page is read at a lower resolution). */
const MAX_PIXELS = 16e6

/**
 * Reads the marker beside each board on the page, in the order given. Every board on the page should be passed,
 * even ones already read: a marker is only given to the board it is nearest to, and the page's boards together show
 * which way the book prints its markers.
 * @param boards each board's 8x8 squares, as fractions of the page
 */
export async function readSideMarkers(page: PDFPageProxy, boards: NormRect[]): Promise<MarkerSearch[]> {
  if (!boards.length) return []
  const base = page.getViewport({ scale: 1 })
  const smallest = Math.min(...boards.map((b) => b.w * base.width))
  let scale = Math.min(6, Math.max(1, (8 * SQUARE_PX) / smallest))
  scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (base.width * base.height)))
  const vp = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(vp.width)
  canvas.height = Math.round(vp.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await timed('pdf.render.markers', page.render({ canvas, canvasContext: ctx, viewport: vp }).promise)
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = canvas.height = 0
  const gray = toGray(data, width, height)
  const px = boards.map((b) => ({ x0: b.x * width, y0: b.y * height, x1: (b.x + b.w) * width, y1: (b.y + b.h) * height }))
  return findSideMarkers(gray, px)
}

/** What a diagram keeps of a search: the reading without its pixel box, null when there was no marker. */
export function markerReading(s: MarkerSearch): MarkerReading | null {
  if (!s.marker) return null
  const { box: _box, ...m } = s.marker
  return s.doubt === 'unclear' || s.doubt === 'conflict' ? { ...m, doubt: s.doubt } : m
}

/** A stored diagram's board, from its hit-box (which the page scan sets 3% wider than the board on each side). */
export function boardOf(rect: NormRect): NormRect {
  const k = 0.03 / 1.06
  return { x: rect.x + rect.w * k, y: rect.y + rect.h * k, w: rect.w * (1 - 2 * k), h: rect.h * (1 - 2 * k) }
}
