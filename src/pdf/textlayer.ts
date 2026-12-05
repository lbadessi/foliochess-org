// The invisible text over a PDF page: lets the reader select and copy text, and
// gives the move finder something to read. Built once per page as plain DOM
// (detached until the page is on screen), so moves linked in it stay linked.
//
// Positions are fractions of the page and font sizes are multiples of the page
// width (the --pw CSS variable), so one layer fits every zoom level.
import type { PDFPageProxy } from './pdf'
import type { Diagram } from '../chess/types'

interface Item {
  str: string
  left: number
  top: number
  h: number
  w: number
  scale: number
  eol: boolean
  family: string
}

let measureCtx: CanvasRenderingContext2D | null = null
function measure(str: string, family: string) {
  measureCtx ??= document.createElement('canvas').getContext('2d')!
  measureCtx.font = `100px ${family}`
  return measureCtx.measureText(str).width
}

/** Characters of a diagram font (boards printed as text use the Private Use Area). */
const PUA = /[-]/g

export async function buildPageText(page: PDFPageProxy): Promise<HTMLDivElement> {
  const vp = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const items: Item[] = []
  for (const it of content.items) {
    if (!('str' in it) || !it.str) continue
    const str = it.str
    // Boards drawn with a chess diagram font: not text anyone wants to copy or read.
    const pua = str.match(PUA)?.length ?? 0
    if (pua && pua >= str.replace(/\s/g, '').length / 2) continue
    const style = content.styles[it.fontName]
    // Page transform times the item's own: [a b c d e f] in viewport pixels at scale 1.
    const [a, b, c, d, e, f] = vp.transform
    const t = it.transform
    const tx = [a * t[0] + c * t[1], b * t[0] + d * t[1], a * t[2] + c * t[3], b * t[2] + d * t[3], a * t[4] + c * t[5] + e, b * t[4] + d * t[5] + f]
    if (Math.abs(tx[1]) > Math.abs(tx[0]) * 0.1) continue // rotated text (spines, margins)
    const h = Math.hypot(tx[2], tx[3])
    if (h < 1) continue
    const ascent = style?.ascent ? style.ascent : style?.descent ? 1 + style.descent : 0.8
    const top = tx[5] - h * ascent
    // Running heads and page numbers at the very top or bottom.
    if (/^\s*\d{1,4}\s*$/.test(str) && (top < vp.height * 0.08 || top > vp.height * 0.9)) continue
    const w = it.width * Math.abs(a || d)
    const family = style?.fontFamily ?? 'sans-serif'
    // Pieces printed in a chess font are separate items ("£" then "xf2"): join pieces of
    // text that touch on the same line, so a move is one piece of text.
    const last = items.at(-1)
    if (last && !last.eol && Math.abs(top - last.top) < h * 0.3 && Math.abs(h - last.h) < h * 0.12 && Math.abs(tx[4] - (last.left + last.w)) < h * 0.15) {
      last.str += str
      last.w = tx[4] + w - last.left
      last.eol = it.hasEOL
      last.family = family
      continue
    }
    items.push({ str, left: tx[4], top, h, w, scale: 1, eol: it.hasEOL, family })
  }
  for (const it of items) {
    const measured = it.str.trim() ? measure(it.str, it.family) : 0
    if (measured > 0 && it.w > 0) it.scale = (it.w * 100) / (measured * it.h)
  }

  const layer = document.createElement('div')
  layer.className = 'textLayer'
  let par: HTMLDivElement | null = null
  let prev: Item | null = null
  let lineLeft = 0
  let lastSpan: HTMLSpanElement | null = null
  for (const it of items) {
    const sameLine = prev && Math.abs(it.top - prev.top) < prev.h * 0.5 && it.left >= prev.left
    if (!sameLine) {
      // A paragraph ends at a larger gap, an indent, a change of size, or a new column.
      const gap = prev ? it.top - prev.top : Infinity
      const newPar =
        !prev ||
        gap > prev.h * 1.75 ||
        gap < 0 ||
        it.left > lineLeft + it.h * 0.8 ||
        it.left < lineLeft - it.h * 3 ||
        Math.abs(it.h - prev.h) > prev.h * 0.15
      if (lastSpan && !/[\s-]$/.test(lastSpan.textContent ?? '')) lastSpan.textContent += ' '
      if (newPar || !par) {
        par = document.createElement('div')
        par.dataset.top = String(it.top / vp.height)
        par.dataset.left = String(it.left / vp.width)
        layer.append(par)
      }
      lineLeft = it.left
    }
    const span = document.createElement('span')
    span.textContent = it.str + (it.eol && !/[\s-]$/.test(it.str) ? ' ' : '')
    span.style.left = `${(100 * it.left) / vp.width}%`
    span.style.top = `${(100 * it.top) / vp.height}%`
    span.style.fontSize = `calc(var(--pw) * ${(it.h / vp.width).toFixed(5)})`
    if (Math.abs(it.scale - 1) > 0.01) span.style.transform = `scaleX(${it.scale.toFixed(3)})`
    par!.append(span)
    lastSpan = span
    prev = it
  }
  layer.dataset.page = String(page.pageNumber)
  return layer
}

/**
 * Marks where each diagram sits in the page's text, so moves after it can
 * start from it: before the first paragraph that begins below the board's top
 * in the same column.
 */
export function placeDiagrams(layer: HTMLDivElement, diagrams: Diagram[]) {
  layer.querySelectorAll(':scope > .pdf-fig').forEach((x) => x.remove())
  for (const d of [...diagrams].sort((a, b) => a.rect.y - b.rect.y)) {
    const fig = document.createElement('i')
    fig.className = 'epub-fig pdf-fig'
    fig.dataset.id = d.id
    const pars = Array.from(layer.children) as HTMLElement[]
    const after = pars.find(
      (p) =>
        !p.classList.contains('pdf-fig') &&
        Number(p.dataset.top) > d.rect.y + d.rect.h * 0.3 &&
        Number(p.dataset.left) < d.rect.x + d.rect.w &&
        // Text in another column to the left starts before the board does.
        Number(p.dataset.left) > d.rect.x - 0.25,
    )
    // Puzzle books number their diagrams ("43" beside the board's top-left corner);
    // solutions pages then refer to them by that number.
    const num = numberFor(layer, d.rect)
    if (num) fig.dataset.num = num
    layer.insertBefore(fig, after ?? null)
  }
}

function numberFor(layer: HTMLDivElement, r: Diagram['rect']): string | undefined {
  let best: { n: string; dist: number } | undefined
  for (const s of layer.querySelectorAll<HTMLSpanElement>(':scope > div > span')) {
    const t = s.textContent?.trim() ?? ''
    if (!/^\d{1,4}\.?$/.test(t)) continue
    const x = parseFloat(s.style.left) / 100
    const y = parseFloat(s.style.top) / 100
    if (x < r.x - 0.15 || x > r.x + Math.min(0.05, r.w * 0.2) || y < r.y - 0.05 || y > r.y + r.h * 0.25) continue
    const dist = Math.hypot(x - r.x, y - r.y)
    if (!best || dist < best.dist) best = { n: t.replace('.', ''), dist }
  }
  return best?.n
}
