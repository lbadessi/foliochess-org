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

const MAX_BOARDS = 4
const MIN_BOARDNESS = 0.5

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

  // The finder locks onto the strongest grid in its view, so a page with text
  // and several diagrams can hide one. Search the whole page, then overlapping
  // windows of it, and merge what they find.
  const W = gray.width
  const H = gray.height
  const windows: [number, number, number, number][] = [[0, 0, W, H]]
  for (const [fw, fh] of [[0.6, 0.45]] as const) {
    const ww = Math.round(W * fw)
    const wh = Math.round(H * fh)
    for (let y = 0; y + wh <= H + 1; y += Math.round(wh / 2)) {
      for (let x = 0; x + ww <= W + 1; x += Math.round(ww / 2)) {
        windows.push([x, y, Math.min(ww, W - x), Math.min(wh, H - y)])
      }
    }
  }
  const found: BoardCorners[] = []
  for (const [wx, wy, ww, wh] of windows) {
    for (const c of findInWindow(crop(gray, wx, wy, ww, wh), canvas.width)) {
      const box = { x0: c.x0 + wx, y0: c.y0 + wy, x1: c.x1 + wx, y1: c.y1 + wy }
      if (!found.some((f) => overlaps(toRect(f, 1, 1), toRect(box, 1, 1)))) found.push(box)
    }
  }
  return found.map((c) => {
    // Generous margin: the finder can be off by a square on hatched boards;
    // the recognizer locates the exact board inside this region.
    const m = 0.2 * (c.x1 - c.x0)
    const r = toRect({ x0: c.x0 - m, y0: c.y0 - m, x1: c.x1 + m, y1: c.y1 + m }, W, H)
    return { x: Math.max(0, r.x), y: Math.max(0, r.y), w: Math.min(1 - Math.max(0, r.x), r.w), h: Math.min(1 - Math.max(0, r.y), r.h) }
  })
}

function toRect(c: BoardCorners, W: number, H: number): NormRect {
  return { x: c.x0 / W, y: c.y0 / H, w: (c.x1 - c.x0) / W, h: (c.y1 - c.y0) / H }
}

function crop(g: GrayImage, x: number, y: number, w: number, h: number): GrayImage {
  const data = new Float32Array(w * h)
  for (let r = 0; r < h; r++) data.set(g.data.subarray((y + r) * g.width + x, (y + r) * g.width + x + w), r * w)
  return { data, width: w, height: h }
}

function findInWindow(gray: GrayImage, pageWidth: number): BoardCorners[] {
  const boards: BoardCorners[] = []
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
    const bigEnough = w > pageWidth * 0.12
    if (import.meta.env.DEV) console.debug('[detect] candidate', { ...c, bness, square, bigEnough })
    if (square && bigEnough && bness >= MIN_BOARDNESS) boards.push(c)
    gray = mask(gray, c)
    if (c !== first) gray = mask(gray, first)
  }
  return boards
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
