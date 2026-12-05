// Finds and reads chess diagrams inside one EPUB image.
//
// The trained page detector looks at the image laid out like a book page
// (the image centred on white, about the size diagrams have on a page). Each
// board it finds is cropped from the full-resolution image and read with the
// detector's box as a hint, the same way PDF pages are handled. An image the
// detector skips is still read whole when it is square-ish, and kept only if
// that read is confident.
import type { NormRect, Side } from '../chess/types'
import { recognizeDiagram, type Recognition } from '../recognition/recognizer'
import { detectModelInWorker } from '../recognition/vision'
import { DET_H, DET_W } from '../pdf/detect-model'
import { overlaps } from '../pdf/detect-core'

export interface ImageRead {
  /** Where the board is, as fractions of the image. */
  rect: NormRect
  read: Recognition
  /** A printed "W" or "B" beside the board (side to move), when there is one. */
  marker: Side | null
}

/** Images smaller than this (in pixels, either side) are icons or ornaments. */
const MIN_SIDE = 96

async function bitmapOf(blob: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(blob)
  } catch {
    return null // SVG in some browsers, or a broken file
  }
}

/** Draws the image onto a white canvas (flattening transparency) and returns it as PNG. */
async function crop(bmp: ImageBitmap, r: NormRect, target = 560): Promise<Blob> {
  const sx = r.x * bmp.width
  const sy = r.y * bmp.height
  const sw = r.w * bmp.width
  const sh = r.h * bmp.height
  const scale = Math.min(4, Math.max(1, target / Math.max(sw, sh)))
  const canvas = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas.convertToBlob({ type: 'image/png' })
}

/** Boards the page detector sees in the image, as fractions of the image. */
async function detect(bmp: ImageBitmap): Promise<NormRect[]> {
  // Book diagrams fill about half a page's width; lay the image out that way.
  const s = Math.min((DET_W * 0.55) / bmp.width, (DET_H * 0.6) / bmp.height)
  const w = bmp.width * s
  const h = bmp.height * s
  const ox = (DET_W - w) / 2
  const oy = (DET_H - h) / 3
  const canvas = new OffscreenCanvas(DET_W, DET_H)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, DET_W, DET_H)
  ctx.drawImage(bmp, ox, oy, w, h)
  const boxes = await detectModelInWorker(ctx.getImageData(0, 0, DET_W, DET_H))
  return boxes
    .map(([x0, y0, x1, y1]) => ({ x: (x0 - ox) / w, y: (y0 - oy) / h, w: (x1 - x0) / w, h: (y1 - y0) / h }))
    .filter((r) => r.w > 0.15 && r.h > 0.15)
}

const clamp = (r: NormRect): NormRect => {
  const x = Math.max(0, r.x)
  const y = Math.max(0, r.y)
  return { x, y, w: Math.min(1 - x, r.x + r.w - x), h: Math.min(1 - y, r.y + r.h - y) }
}

/** Reads the board inside `board` (detector box, or null for the whole image). */
async function readAt(bmp: ImageBitmap, board: NormRect | null): Promise<ImageRead | null> {
  // Crop with room for the frame and coordinates around the 8x8 squares.
  const region = board ? clamp({ x: board.x - board.w * 0.2, y: board.y - board.h * 0.2, w: board.w * 1.4, h: board.h * 1.4 }) : { x: 0, y: 0, w: 1, h: 1 }
  const hint = board
    ? {
        x0: (board.x - region.x) / region.w,
        y0: (board.y - region.y) / region.h,
        x1: (board.x + board.w - region.x) / region.w,
        y1: (board.y + board.h - region.y) / region.h,
      }
    : null
  const read = await recognizeDiagram(await crop(bmp, region), null, hint)
  if (!read) return null
  const b = read.box
  const rect = b
    ? {
        x: region.x + b.x0 * region.w,
        y: region.y + b.y0 * region.h,
        w: (b.x1 - b.x0) * region.w,
        h: (b.y1 - b.y0) * region.h,
      }
    : region
  const out = clamp({ x: rect.x - rect.w * 0.03, y: rect.y - rect.h * 0.03, w: rect.w * 1.06, h: rect.h * 1.06 })
  return { rect: out, read, marker: sideMarker(bmp, out) }
}

/**
 * Some books print the side to move as a lone letter beside the board, "W" or
 * "B" (Batsford style). Looks left, then right, of the board for one
 * letter-sized mark. At the small sizes ebooks use, a W is about as wide as it
 * is tall and has rows crossed by three strokes; a B is narrower and never has
 * more than two. Coordinates (eight marks spread down the side) and frame
 * lines are ignored.
 */
function sideMarker(bmp: ImageBitmap, board: NormRect): Side | null {
  const W = bmp.width
  const H = bmp.height
  const y0 = Math.round(board.y * H)
  const h = Math.round(board.h * H)
  const strips = [
    [0, Math.round(board.x * W)],
    [Math.round((board.x + board.w) * W), W],
  ]
  for (const [x0, x1] of strips) {
    const w = x1 - x0
    if (w < 6 || h < 40) continue
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bmp, x0, y0, w, h, 0, 0, w, h)
    const px = ctx.getImageData(0, 0, w, h).data
    const ink = (x: number, y: number) => {
      const i = (y * w + x) * 4
      return px[i] + px[i + 1] + px[i + 2] < 3 * 175
    }
    // Columns that are mostly ink are a frame or a rule, not a letter.
    const cols = Array.from({ length: w }, (_, x) => {
      let n = 0
      for (let y = 0; y < h; y++) n += ink(x, y) ? 1 : 0
      return n < h * 0.4
    })
    let bx0 = w
    let bx1 = -1
    let by0 = h
    let by1 = -1
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!cols[x] || !ink(x, y)) continue
        bx0 = Math.min(bx0, x)
        bx1 = Math.max(bx1, x)
        by0 = Math.min(by0, y)
        by1 = Math.max(by1, y)
      }
    }
    if (bx1 < 0) continue
    const mw = bx1 - bx0 + 1
    const mh = by1 - by0 + 1
    if (mh < h * 0.03 || mh > h * 0.15 || mw < 3) return null
    let maxRuns = 0
    for (let y = by0; y <= by1; y++) {
      let runs = 0
      for (let x = bx0; x <= bx1; x++) if (cols[x] && ink(x, y) && !(x > bx0 && cols[x - 1] && ink(x - 1, y))) runs++
      maxRuns = Math.max(maxRuns, runs)
    }
    const ratio = mw / mh
    if (ratio >= 0.95 && maxRuns >= 3) return 'w'
    if (ratio <= 0.9 && maxRuns <= 2) return 'b'
    return null
  }
  return null
}

const score = (r: ImageRead | null) => (r ? (r.read.plausible ? 1 : 0) + r.read.minConfidence : -1)

/**
 * @param manual the reader double-tapped this image: return the best read
 *               even when it is doubtful, so it opens in the editor
 */
export async function readImage(blob: Blob, manual = false): Promise<ImageRead[]> {
  const bmp = await bitmapOf(blob)
  if (!bmp) return []
  try {
    if (!manual && Math.min(bmp.width, bmp.height) < MIN_SIDE) return []
    const found: ImageRead[] = []
    const boxes = await detect(bmp)
    for (const box of boxes) {
      let r = await readAt(bmp, box)
      // A doubtful read of the only board in the picture: reading the whole
      // picture sometimes finds the grid better. Keep the better read.
      if (boxes.length === 1 && !r?.read.reliable) {
        const whole = await readAt(bmp, null)
        if (score(whole) > score(r)) r = whole
      }
      // Without a page around it, a picture the detector boxed is kept only when
      // it reads like a position: photos and ornaments read as nonsense.
      if (r && (manual || r.read.plausible || r.read.minConfidence >= 0.6) && !found.some((f) => overlaps(f.rect, r.rect))) found.push(r)
    }
    if (found.length || (boxes.length && !manual)) return found
    const aspect = bmp.width / bmp.height
    if (!manual && (aspect < 0.75 || aspect > 1.35)) return []
    const whole = await readAt(bmp, null)
    if (whole && (manual || (whole.read.reliable && whole.read.plausible))) return [whole]
    return []
  } finally {
    bmp.close()
  }
}
