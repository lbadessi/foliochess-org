// Finds diagrams on a whole page: renders it here, searches it in a vision worker.
//
// Default: the trained detector (training/train_detector.py) looks at the page
// once, at 384x512. The classic finder (detect-core.ts) searches the page many
// times at 1100px and is about 20x slower; it remains the fallback if the model
// can't load, joins in for "Find diagrams" on a single page, and can be forced
// with ?detector=classic.
import type { PDFPageProxy } from './pdf'
import type { NormRect } from '../chess/types'
import { detectInWorker, detectModelInWorker } from '../recognition/vision'
import { DET_H, DET_W } from './detect-model'
import { overlaps } from './detect-core'
import { timed } from './scanprof'

export { overlaps }

const forceClassic = new URLSearchParams(location.search).get('detector') === 'classic'
let modelBroken = false

/**
 * @param thorough also run the classic finder and merge (for re-scanning one page)
 */
export async function findDiagramRects(page: PDFPageProxy, thorough = false): Promise<NormRect[]> {
  if (forceClassic || modelBroken) return classic(page)
  let found: NormRect[]
  try {
    found = await model(page)
  } catch (e) {
    console.warn('diagram detector unavailable, using the classic finder:', (e as Error).message)
    modelBroken = true
    return classic(page)
  }
  if (!thorough) return found
  for (const r of await classic(page)) if (!found.some((f) => overlaps(f, r))) found.push(r)
  return found
}

async function render(page: PDFPageProxy, scale: number, width: number, height: number, key: string) {
  const vp = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  await timed(key, page.render({ canvas, canvasContext: ctx, viewport: vp }).promise)
  const img = ctx.getImageData(0, 0, width, height)
  canvas.width = canvas.height = 0
  return { img, vp }
}

async function model(page: PDFPageProxy): Promise<NormRect[]> {
  const base = page.getViewport({ scale: 1 })
  // Fit the page into the detector input at the top-left; the rest stays white.
  const s = Math.min(DET_W / base.width, DET_H / base.height)
  const { img } = await render(page, s, DET_W, DET_H, 'pdf.render.detector')
  const pw = base.width * s
  const ph = base.height * s
  return (await timed('vision.detector', detectModelInWorker(img))).map(([x0, y0, x1, y1]) => {
    // The detector boxes the 8x8 squares; add room for the frame and labels.
    // The recognizer finds the exact board inside, and the hit-box snaps to it.
    const m = 0.2 * (x1 - x0)
    return clamp({ x: (x0 - m) / pw, y: (y0 - m) / ph, w: (x1 - x0 + 2 * m) / pw, h: (y1 - y0 + 2 * m) / ph })
  })
}

/** The classic finder alone: a second opinion for boards the detector boxed but that read badly. */
export async function classic(page: PDFPageProxy): Promise<NormRect[]> {
  const base = page.getViewport({ scale: 1 })
  // About 1100px tall: diagram squares land around 15-30px, enough for the finder.
  const scale = 1100 / base.height
  const { img } = await render(page, scale, Math.round(base.width * scale), 1100, 'pdf.render.classic')
  return timed('vision.classic', detectInWorker(img))
}

function clamp(r: NormRect): NormRect {
  const x = Math.max(0, r.x)
  const y = Math.max(0, r.y)
  return { x, y, w: Math.min(1 - x, r.w - (x - r.x)), h: Math.min(1 - y, r.h - (y - r.y)) }
}
