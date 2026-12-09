// pdf.js helpers: open a book, crop a diagram region, read nearby text.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import type { NormRect, Orientation } from '../chess/types'
import { timed } from './scanprof'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type { PDFDocumentProxy, PDFPageProxy, TextContent }

/** Returns the loading task: `.promise` gives the document, `.destroy()` frees it. */
export function openPdf(data: ArrayBuffer) {
  // Absolute, because pdf.js resolves these from its worker script, not the page.
  const vendor = new URL(`${import.meta.env.BASE_URL}vendor/pdfjs/`, location.href).href
  return pdfjs.getDocument({
    data,
    // Without these, scanned books (CCITT/JBIG2/JPEG 2000 images) render blank.
    wasmUrl: `${vendor}wasm/`,
    cMapUrl: `${vendor}cmaps/`,
    cMapPacked: true,
    // Font names ("…-Bold") tell the move finder which moves are the game and which are notes.
    fontExtraProperties: true,
    standardFontDataUrl: `${vendor}standard_fonts/`,
  })
}

/** Render just the selected region (plus a small margin) at a resolution
 *  that gives the recognizer about 512px across the board. The pixels go to the
 *  vision worker as they are: encoding them as a PNG took longer than drawing them. */
export async function cropRegion(
  page: PDFPageProxy,
  rect: NormRect,
  margin = 0.04,
): Promise<{ image: ImageData; region: NormRect }> {
  const base = page.getViewport({ scale: 1 })
  const boxPts = Math.max(rect.w * base.width, rect.h * base.height)
  const scale = Math.min(6, Math.max(1.5, 560 / boxPts))
  const vp = page.getViewport({ scale })
  const mx = rect.w * margin
  const my = rect.h * margin
  const x0 = Math.max(0, rect.x - mx) * vp.width
  const y0 = Math.max(0, rect.y - my) * vp.height
  const x1 = Math.min(1, rect.x + rect.w + mx) * vp.width
  const y1 = Math.min(1, rect.y + rect.h + my) * vp.height
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(x1 - x0)
  canvas.height = Math.round(y1 - y0)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  // Shift the page so the region lands at the canvas origin.
  await timed('pdf.render.crop', page.render({
    canvas,
    canvasContext: ctx,
    viewport: vp,
    transform: [1, 0, 0, 1, -x0, -y0],
  }).promise)
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = canvas.height = 0
  const region = { x: x0 / vp.width, y: y0 / vp.height, w: (x1 - x0) / vp.width, h: (y1 - y0) / vp.height }
  return { image, region }
}

interface TextBit {
  str: string
  x: number
  y: number
  w: number
  h: number
}

/** A book's page text, read once per page for the whole app: the text layer takes it whole, and each diagram
 *  looks at its page's text twice (labels, caption), and a page can have several diagrams. */
export interface BookText {
  /** For the text layer, which asks once per page: hands the text over and stops keeping it. */
  take(pageNumber: number): Promise<TextContent>
  /** The page's text as positioned bits (kept: small). */
  bits(pageNumber: number): Promise<TextBit[]>
}

const texts = new WeakMap<PDFDocumentProxy, BookText>()

export function bookText(doc: PDFDocumentProxy): BookText {
  let text = texts.get(doc)
  if (text) return text
  const contents = new Map<number, Promise<TextContent>>()
  const bits = new Map<number, Promise<TextBit[]>>()
  const read = (n: number) => {
    const content = timed('pdf.getTextContent', doc.getPage(n).then((p) => p.getTextContent()))
    const b = Promise.all([doc.getPage(n), content]).then(([p, c]) => toBits(p, c))
    contents.set(n, content)
    bits.set(n, b)
    b.catch(() => {
      contents.delete(n)
      bits.delete(n)
    })
  }
  text = {
    take(n) {
      if (!contents.has(n) && !bits.has(n)) read(n)
      // The bits are made already (or are being made) from this text: nothing else needs it.
      const content = contents.get(n) ?? doc.getPage(n).then((p) => p.getTextContent())
      contents.delete(n)
      return content
    },
    bits(n) {
      if (!bits.has(n)) read(n)
      return bits.get(n)!
    },
  }
  texts.set(doc, text)
  return text
}

function toBits(page: PDFPageProxy, content: TextContent): TextBit[] {
  const vp = page.getViewport({ scale: 1 })
  const bits: TextBit[] = []
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue
    const [x, y] = vp.convertToViewportPoint(item.transform[4], item.transform[5])
    const h = Math.hypot(item.transform[2], item.transform[3])
    bits.push({ str: item.str, x: x / vp.width, y: (y - h) / vp.height, w: item.width / vp.width, h: h / vp.height })
  }
  return bits
}

/** Text printed just above or below the diagram (captions like "White to move"). */
export async function captionText(text: BookText, pageNumber: number, rect: NormRect): Promise<string> {
  const bits = await text.bits(pageNumber)
  const below = bits.filter(
    (b) =>
      b.x + b.w > rect.x - rect.w * 0.1 &&
      b.x < rect.x + rect.w * 1.1 &&
      b.y > rect.y + rect.h - rect.h * 0.02 &&
      b.y < rect.y + rect.h + rect.h * 0.3,
  )
  const above = bits.filter(
    (b) =>
      b.x + b.w > rect.x - rect.w * 0.1 &&
      b.x < rect.x + rect.w * 1.1 &&
      b.y + b.h < rect.y + rect.h * 0.02 &&
      b.y + b.h > rect.y - rect.h * 0.2,
  )
  const byPos = (a: TextBit, b: TextBit) => a.y - b.y || a.x - b.x
  return [...below.sort(byPos), ...above.sort(byPos)].map((b) => b.str).join(' ')
}

/** Orientation from the file letters printed under the board, when the
 *  PDF has them as text: "a b c … h" means White at the bottom. */
export async function orientationFromLabels(text: BookText, pageNumber: number, rect: NormRect): Promise<Orientation | null> {
  const bits = await text.bits(pageNumber)
  const letters = bits
    .filter(
      (b) =>
        /^[a-h]$/i.test(b.str.trim()) &&
        b.x >= rect.x - rect.w * 0.05 &&
        b.x <= rect.x + rect.w * 1.05 &&
        b.y >= rect.y + rect.h * 0.85 &&
        b.y <= rect.y + rect.h * 1.15,
    )
    .sort((a, b) => a.x - b.x)
    .map((b) => b.str.trim().toLowerCase())
  if (letters.length < 4) return null
  const first = letters[0]
  const last = letters[letters.length - 1]
  if (first < last) return 'white'
  if (first > last) return 'black'
  return null
}
