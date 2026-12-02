// Interim diagram finder for whole pages, until the trained detector lands.
// Uses fenshot's gradient-peak board finder (a port of tensorflow_chessbot's
// chessboard_finder, MIT) repeatedly, masking each board it finds.
import {
  boardness,
  findBlurredBoardCandidates,
  findChessboardCorners,
  rgbaToGray,
  snapCorners,
  type BoardCorners,
  type GrayImage,
} from '@scoriiu/fenshot'
import type { PDFPageProxy } from './pdf'
import type { NormRect } from '../chess/types'

const MAX_BOARDS = 6
const MIN_BOARDNESS = 0.6

export async function findDiagramRects(page: PDFPageProxy): Promise<NormRect[]> {
  const base = page.getViewport({ scale: 1 })
  // About 1100px tall: diagram squares land around 15-30px, enough for the finder.
  const vp = page.getViewport({ scale: 1100 / base.height })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(vp.width)
  canvas.height = Math.round(vp.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let gray: GrayImage = rgbaToGray(rgba, canvas.width, canvas.height)

  const rects: NormRect[] = []
  for (let i = 0; i < MAX_BOARDS; i++) {
    // The plain finder misses some hatched boards; the blurred-copy search finds them.
    const first = findChessboardCorners(gray) ?? findBlurredBoardCandidates(gray, [])[0]
    if (!first) break
    // Hatched squares can pull the grid off by a fraction of a square:
    // also try the grid-snapped box and the boxes found on a blurred copy,
    // and keep whichever looks most like a chessboard.
    // (Only boxes over the same board: the blurred search also returns other boards.)
    const near = (k: BoardCorners) =>
      Math.min(k.x1, first.x1) > Math.max(k.x0, first.x0) && Math.min(k.y1, first.y1) > Math.max(k.y0, first.y0)
    const candidates: BoardCorners[] = [
      first,
      snapCorners(gray, first),
      ...findBlurredBoardCandidates(gray, [first]).filter(near),
    ]
    let c = first
    let bness = -1
    for (const k of candidates) {
      const b = boardness(gray, k)
      if (b > bness) {
        bness = b
        c = k
      }
    }
    const w = c.x1 - c.x0
    const h = c.y1 - c.y0
    const square = Math.abs(w - h) < 0.12 * Math.max(w, h)
    const bigEnough = w > canvas.width * 0.12
    if (import.meta.env.DEV) console.debug('[detect] candidate', { ...c, bness, square, bigEnough })
    if (square && bigEnough && bness >= MIN_BOARDNESS) {
      // Keep a small margin so the recognizer can see the frame.
      const m = 0.06 * w
      rects.push({
        x: Math.max(0, (c.x0 - m) / canvas.width),
        y: Math.max(0, (c.y0 - m) / canvas.height),
        w: Math.min(1, (w + 2 * m) / canvas.width),
        h: Math.min(1, (h + 2 * m) / canvas.height),
      })
    }
    gray = mask(gray, c)
    if (c !== first) gray = mask(gray, first)
  }
  return rects
}

function mask(g: GrayImage, box: { x0: number; y0: number; x1: number; y1: number }): GrayImage {
  const data = Float32Array.from(g.data)
  const pad = 0.05 * (box.x1 - box.x0)
  const x0 = Math.max(0, Math.floor(box.x0 - pad))
  const y0 = Math.max(0, Math.floor(box.y0 - pad))
  const x1 = Math.min(g.width, Math.ceil(box.x1 + pad))
  const y1 = Math.min(g.height, Math.ceil(box.y1 + pad))
  for (let y = y0; y < y1; y++) data.fill(255, y * g.width + x0, y * g.width + x1)
  return { data, width: g.width, height: g.height }
}

export function overlaps(a: NormRect, b: NormRect): boolean {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return ix * iy > 0.3 * Math.min(a.w * a.h, b.w * b.h)
}
