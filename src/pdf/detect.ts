// Finds diagrams on a whole page: renders it here, searches it in the vision worker.
import type { PDFPageProxy } from './pdf'
import type { NormRect } from '../chess/types'
import { detectInWorker } from '../recognition/vision'

export { overlaps } from './detect-core'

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
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = canvas.height = 0
  return detectInWorker(img)
}
