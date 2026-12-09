// A PDF's diagrams as a puzzle book: in reading order, each with its page, its place on the page, the number the
// book prints beside it, the section it is in, and the solution the book gives for it (src/puzzles/solutions.ts).
//
// Built from what the reader already has: the diagrams it found, and the text layer of every page (where the move
// linker has placed each diagram and read its number, see placeDiagrams in src/pdf/textlayer.ts).
import type { PDFDocumentProxy } from '../pdf/pdf'
import type { Diagram } from '../chess/types'
import { findSolutions, type NumberedPuzzle, type Solution } from './solutions.ts'
import { readContents, runningHeads, type PageText, type Para, type Section } from './contents.ts'

export interface Puzzle {
  /** The diagram's id: what progress is saved under. */
  id: string
  diagram: Diagram
  page: number
  /** 1-based place on its page, in reading order (down the left column, then the next). */
  index: number
  /** The number the book prints beside it. */
  num?: string
  /** The book's section it is in (from the PDF's outline, or the page's running head). */
  section?: string
  solution: Solution | null
}

/** A page's diagrams in reading order: columns left to right, each top to bottom. */
export function readingOrder(ds: Diagram[]): Diagram[] {
  const byX = [...ds].sort((a, b) => a.rect.x - b.rect.x)
  const col = new Map<string, number>()
  let c = -1
  let right = -Infinity
  for (const d of byX) {
    // A board that starts left of where the current column's boards end is in that column.
    if (d.rect.x >= right - 0.02) {
      c++
      right = d.rect.x + d.rect.w
    } else right = Math.max(right, d.rect.x + d.rect.w)
    col.set(d.id, c)
  }
  return [...ds].sort((a, b) => col.get(a.id)! - col.get(b.id)! || a.rect.y - b.rect.y)
}

/** Each diagram's printed number, as the move linker read it into the text layers. */
function numbersIn(layers: HTMLDivElement[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const l of layers) for (const f of l?.querySelectorAll<HTMLElement>('.pdf-fig[data-num]') ?? []) out.set(f.dataset.id!, f.dataset.num!)
  return out
}

/** Whether a span of a page's text is printed inside one of its boards (its coordinates, a scan's reading of it). */
function inBoard(s: HTMLElement, boards: Diagram[]): boolean {
  const x = parseFloat(s.style.left) / 100
  const y = parseFloat(s.style.top) / 100
  return !!s.dataset.board || boards.some((d) => x > d.rect.x && x < d.rect.x + d.rect.w && y > d.rect.y && y < d.rect.y + d.rect.h - 0.005)
}

/**
 * The whole book's text in reading order, with which characters are bold, and where each diagram is in it. Text
 * printed inside a board (its coordinates, a scan's reading of its pieces) is left out.
 */
function bookText(layers: HTMLDivElement[], byPage: Map<number, Diagram[]>) {
  const parts: string[] = []
  const bold: number[] = []
  const at = new Map<string, number>()
  let n = 0
  const add = (s: string, b: boolean) => {
    parts.push(s)
    for (let i = 0; i < s.length; i++) bold.push(b ? 1 : 0)
    n += s.length
  }
  layers.forEach((layer, i) => {
    if (!layer) return
    const boards = byPage.get(i + 1) ?? []
    for (const el of layer.children as HTMLCollectionOf<HTMLElement>) {
      if (el.classList.contains('pdf-fig')) {
        at.set(el.dataset.id!, n)
        continue
      }
      for (const s of el.children as HTMLCollectionOf<HTMLElement>) {
        if (inBoard(s, boards)) continue
        // A span's own text, then the text of what's inside it (a linked move's spans), each in its own weight.
        const walk = (node: Node) => {
          for (const c of node.childNodes) {
            if (c.nodeType === Node.TEXT_NODE) add(c.textContent ?? '', !!c.parentElement?.closest('b, strong'))
            else walk(c)
          }
        }
        walk(s)
      }
      add('\n', false)
    }
    add('\n', false)
  })
  return { text: parts.join(''), bold: Uint8Array.from(bold), at }
}

/** The book's sections by first page, from the PDF's outline (bookmarks). */
export async function readOutline(doc: PDFDocumentProxy): Promise<{ page: number; title: string }[]> {
  const out: { page: number; title: string }[] = []
  try {
    const walk = async (items: Awaited<ReturnType<PDFDocumentProxy['getOutline']>>) => {
      for (const it of items ?? []) {
        try {
          const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest
          const ref = dest?.[0]
          const index = typeof ref === 'number' ? ref : ref ? await doc.getPageIndex(ref) : null
          if (index !== null && it.title?.trim()) out.push({ page: index + 1, title: it.title.trim() })
        } catch {
          // a bookmark to nowhere
        }
        await walk(it.items)
      }
    }
    await walk(await doc.getOutline())
  } catch {
    return []
  }
  // Deeper bookmarks come after their parent in the outline, so for one page the last one listed is the most precise.
  return out.map((o, i) => ({ ...o, i })).sort((a, b) => a.page - b.page || a.i - b.i).map(({ page, title }) => ({ page, title }))
}

/** Each page's text as paragraphs of lines, for reading its contents and running heads (src/puzzles/contents.ts). */
function pageTexts(layers: HTMLDivElement[], byPage: Map<number, Diagram[]>): PageText[] {
  return layers.map((layer, i) => {
    const boards = byPage.get(i + 1) ?? []
    const paras: Para[] = []
    for (const el of (layer?.children ?? []) as HTMLCollectionOf<HTMLElement>) {
      if (el.classList.contains('pdf-fig')) continue
      const lines: string[] = []
      let top = NaN
      for (const s of el.children as HTMLCollectionOf<HTMLElement>) {
        if (inBoard(s, boards)) continue
        const t = parseFloat(s.style.top)
        // A span set lower than the last (by more than a raised or lowered letter) starts a new line.
        if (!lines.length || !(Math.abs(t - top) < 0.8)) lines.push('')
        lines[lines.length - 1] += s.textContent ?? ''
        top = t
      }
      const kept = lines.map((l) => l.trim()).filter(Boolean)
      if (kept.length) paras.push({ top: Number(el.dataset.top), lines: kept })
    }
    return paras
  })
}

/**
 * What the book's text says about its diagrams: their printed numbers, their solutions, and where its sections begin
 * (by its printed table of contents, or each page's running head).
 */
export interface BookRead {
  nums: Map<string, string>
  solutions: Map<string, Solution>
  contents: Section[]
  heads: Map<number, string>
}

/**
 * Reads the whole book's text for its puzzles (the slow part: run it once the move linker has placed the diagrams in
 * the text, not for every diagram found). `layers` must all be built.
 */
export function readBook(diagrams: Diagram[], layers: HTMLDivElement[]): BookRead {
  const byPage = new Map<number, Diagram[]>()
  for (const d of diagrams) byPage.set(d.page, [...(byPage.get(d.page) ?? []), d])
  const nums = numbersIn(layers)
  let solutions = new Map<string, Solution>()
  if (nums.size) {
    const { text, bold, at } = bookText(layers, byPage)
    const numbered: NumberedPuzzle[] = []
    for (const d of diagrams) {
      const num = nums.get(d.id)
      if (num && at.has(d.id)) numbered.push({ id: d.id, num, placement: d.placement, side: d.sideToMove, at: at.get(d.id)! })
    }
    solutions = findSolutions(text, bold, numbered)
  }
  const pages = pageTexts(layers, byPage)
  return { nums, solutions, contents: readContents(pages), heads: runningHeads(pages) }
}

/**
 * Where the book's sections begin: its bookmarks if it has a few, else its printed table of contents, else (null)
 * the running heads of its pages.
 */
export function sectionStarts(outline: Section[], read: BookRead | null): Section[] | null {
  if (outline.length >= 2) return outline
  if (read && read.contents.length >= 2) return read.contents
  if (outline.length) return outline
  return null
}

/** A run of the puzzle index: a chapter of the book, or a page where the book names none. */
export interface PuzzleGroup {
  key: string
  title: string
  /** The pages its puzzles are on. */
  first: number
  last: number
  puzzles: Puzzle[]
}

/**
 * The puzzles by the book's sections (chapters, from its outline or running heads), each in the book's order. A book
 * that names no section at all is grouped by page; in one that does, the puzzles before its first section are kept
 * together under "Other puzzles". A section that comes back later in the book (a running head alternating with
 * another) stays one group. No puzzle is ever left out.
 */
export function groupPuzzles(puzzles: Puzzle[]): PuzzleGroup[] {
  const sectioned = puzzles.some((p) => p.section)
  const groups = new Map<string, PuzzleGroup>()
  for (const p of puzzles) {
    const key = sectioned ? (p.section ? `s:${p.section}` : 'other') : `p:${p.page}`
    const title = sectioned ? (p.section ?? 'Other puzzles') : `Page ${p.page}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { key, title, first: p.page, last: p.page, puzzles: [] }))
    g.puzzles.push(p)
    g.first = Math.min(g.first, p.page)
    g.last = Math.max(g.last, p.page)
  }
  return [...groups.values()]
}

/**
 * Whether a puzzle answers what's typed in the index's search: its printed number ("105", "No. 105", "#105"), its
 * page ("50", "p. 50", "page 50"), or a part of its section's name ("easy exercises").
 */
export function matchesQuery(p: Puzzle, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!q) return true
  const num = q.match(/^(?:no\.?|n°|#)\s*(\S+)$/)
  if (num) return p.num?.toLowerCase() === num[1]
  const page = q.match(/^p(?:age|\.)?\s*(\d+)$/)
  if (page) return p.page === Number(page[1])
  if (/^\d+$/.test(q)) return p.num === q || p.page === Number(q)
  return !!p.section?.toLowerCase().includes(q)
}

/** The book's diagrams as puzzles, in reading order. Before the text is read, they come without numbers or solutions. */
export function buildPuzzles(diagrams: Diagram[], outline: { page: number; title: string }[], read: BookRead | null): Puzzle[] {
  const byPage = new Map<number, Diagram[]>()
  for (const d of diagrams) byPage.set(d.page, [...(byPage.get(d.page) ?? []), d])
  const nums = read?.nums ?? new Map<string, string>()
  const solutions = read?.solutions ?? new Map<string, Solution>()
  const starts = sectionStarts(outline, read)
  const heads = starts ? new Map<number, string>() : (read?.heads ?? new Map<number, string>())
  let section: string | undefined
  let o = 0
  const out: Puzzle[] = []
  for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
    if (starts) {
      while (o < starts.length && starts[o].page <= page) section = starts[o++].title
    } else {
      // A running head names the section on the pages that print it; pages that don't go on with the last one.
      for (let p = page; p >= 1 && p > page - 3; p--) {
        const h = heads.get(p)
        if (h) {
          section = h
          break
        }
      }
    }
    readingOrder(byPage.get(page)!).forEach((d, i) => {
      out.push({ id: d.id, diagram: d, page, index: i + 1, num: nums.get(d.id), section, solution: solutions.get(d.id) ?? null })
    })
  }
  return out
}
