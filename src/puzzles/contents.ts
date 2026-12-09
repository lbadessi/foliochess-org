// Where a book's sections begin, read from its own printed pages: its table of contents, or else its running heads.
// For PDFs without bookmarks (src/puzzles/book.ts reads those first), so the puzzle index can group a book by chapter.
//
// Works on plain text (each page's paragraphs and their lines), not the DOM, so it can be tested on its own.

/** A paragraph of a page's text layer: how far down the page it starts (0-1), and its lines. */
export interface Para {
  top: number
  lines: string[]
}
/** The book's pages, page 1 first. */
export type PageText = Para[]

export interface Section {
  /** The PDF page it begins on. */
  page: number
  title: string
}

/** Text as compared: no accents or punctuation, lower case, single spaces. */
export function normalize(s: string): string {
  return s
    // A spacing accent set beside its letter ("Polg´ar"), before NFKD would make it a space and a combining accent.
    .replace(/\s?[´¨ˆ˜ˇ`^~]\s?/g, '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** A title as the book prints it, tidied: spacing accents put back on their letters ("Polg´ar" → "Polgár"). */
export function tidyTitle(s: string): string {
  return s
    .replace(/[´´]\s?([A-Za-z])/g, '$1́')
    .replace(/¨\s?([A-Za-z])/g, '$1̈')
    .normalize('NFC')
    .replace(/[\s.·…_]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface TocEntry {
  title: string
  /** The page number printed beside it, if any. */
  printed?: number
}

// "2.2 Combinations #2 (451-3514) . . . . 88", "1 Mates 9", "Problems 1–48 ........ 2".
const NUMBERED = /^(.*?\p{L}.*?)(?:\s*\.(?:\s*\.)+\s*|\s*[…·_]+\s*|\s+)(\d{1,4})$/u
// "6.1 Polgár sisters’ combinations . . . . ." (its number lost).
const LEADERS_ONLY = /^(.*?\p{L}.*?)(?:\s*\.){3,}$/u
const HEADING = /^(table of )?(contents?|inhalt(sverzeichnis)?|indice|sommaire|table des matieres|contenidos?|spis tresci)$/

/** A line of a contents page as an entry, or null. */
export function tocEntry(line: string): TocEntry | null {
  const s = line.replace(/\s+/g, ' ').trim()
  const m = s.match(NUMBERED)
  if (m) return { title: tidyTitle(m[1]), printed: Number(m[2]) }
  const l = s.match(LEADERS_ONLY)
  if (l) return { title: tidyTitle(l[1]) }
  return null
}

function entriesOf(page: PageText): TocEntry[] {
  return page.flatMap((p) => p.lines).map(tocEntry).filter((e): e is TocEntry => !!e && normalize(e.title).length > 1)
}

/** The book's table of contents: its entries, and the pages it is printed on. Looked for near the front. */
export function readToc(pages: PageText[]): { entries: TocEntry[]; pages: number[] } {
  const last = Math.min(pages.length, Math.max(12, Math.ceil(pages.length * 0.15)), 40)
  for (let i = 0; i < last; i++) {
    const titled = pages[i].some((p) => p.lines.some((l) => HEADING.test(normalize(l))))
    const first = entriesOf(pages[i])
    if (first.filter((e) => e.printed).length < (titled ? 3 : 6)) continue
    const entries = [...first]
    const at = [i + 1]
    // It goes on over the next pages while they read as contents too.
    for (let j = i + 1; j < pages.length && j < i + 12; j++) {
      const more = entriesOf(pages[j])
      if (more.filter((e) => e.printed).length < 2) break
      entries.push(...more)
      at.push(j + 1)
    }
    // A list of numbers that mostly go up, as a contents' page numbers do (not a page of a game's moves).
    const nums = entries.flatMap((e) => (e.printed ? [e.printed] : []))
    const up = nums.slice(1).filter((n, k) => n >= nums[k]).length
    if (up < (nums.length - 1) * 0.7) continue
    return { entries, pages: at }
  }
  return { entries: [], pages: [] }
}

/** The leading number of a title ("2.2", "4", "IV"), and the title without it. */
function splitNumber(title: string): string {
  return normalize(title).replace(/^(chapter |part |section )?(\d+( \d+)*|[ivxlc]+)\s+(?=\S)/, '')
}

/** Whether a page prints this entry as a heading or a running head. */
function printsHeading(texts: string[], full: string, bare: string): boolean {
  for (const text of texts) {
    if (text === full || text === bare) return true
    // A running head with the book's title before it ("5334 Problems ... 2.2 Combinations #2 (451-3514)").
    if (text.endsWith(' ' + full) && full.length > 3) return true
    // "Chapter 4 600 Miniature games", "4.1 f3 (f6) combinations" followed by the rest of its paragraph.
    if (bare.length > 3 && text.endsWith(' ' + bare) && text.length <= bare.length + 14) return true
    if (full !== bare && text.startsWith(full + ' ')) return true
  }
  return false
}

/**
 * Where each entry of the book's printed contents begins, as PDF pages. The printed page numbers seldom are the PDF's
 * (front matter, a cover), and may drift in a book put together from scans: each entry is placed where the book prints
 * it as a heading or running head, near where its page number says; or, where it prints none, by the offset that
 * places the most of them. Empty if the contents can't be placed in the book.
 */
export function locateToc(pages: PageText[], entries: TocEntry[], tocPages: number[]): Section[] {
  const skip = new Set(tocPages)
  const n = pages.length
  const keys = entries.map((e) => ({ full: normalize(e.title), bare: splitNumber(e.title) }))
  // Each page's paragraphs (and their first lines) as compared, worked out once.
  const texts = new Map<number, string[]>()
  const textsOf = (p: number) => {
    let t = texts.get(p)
    if (!t) {
      t = pages[p - 1].flatMap((para) => [normalize(para.lines.join(' ')), normalize(para.lines[0] ?? '')]).filter(Boolean)
      texts.set(p, t)
    }
    return t
  }
  const prints = (p: number, k: number) => p >= 1 && p <= n && !skip.has(p) && printsHeading(textsOf(p), keys[k].full, keys[k].bare)

  // The offset from printed to PDF pages that the most entries agree with.
  let best = 0
  let score = -1
  for (let d = -20; d <= 80; d++) {
    let s = 0
    entries.forEach((e, k) => {
      if (e.printed && prints(e.printed + d, k)) s++
    })
    if (s > score || (s === score && Math.abs(d) < Math.abs(best))) [best, score] = [d, s]
  }
  const numbered = entries.filter((e) => e.printed).length
  if (score < Math.min(2, numbered)) return []

  const out: (Section & { k: number })[] = []
  let prev = 1
  entries.forEach((e, k) => {
    let start: number | null = null
    if (e.printed) {
      const want = e.printed + best
      // The page printing it nearest to where it should be, then back to the first of its run (a running head is
      // on every page of its section).
      for (let r = 0; r <= 12 && start === null; r++) {
        if (prints(want - r, k)) start = want - r
        else if (prints(want + r, k)) start = want + r
      }
      if (start !== null) while (start > 1 && prints(start - 1, k)) start--
      start ??= Math.min(n, Math.max(1, want))
    } else {
      // No page number: the first page after the entry before it that prints it, up to where the next one begins.
      const next = entries.slice(k + 1).find((x) => x.printed)
      const end = next ? Math.min(n, next.printed! + best + 12) : n
      for (let p = prev; p <= end && start === null; p++) if (prints(p, k)) start = p
    }
    if (start === null) return
    prev = Math.max(prev, start)
    out.push({ page: start, title: e.title, k })
  })
  // For one page the entry listed last is the most precise ("1 Mates", then "1.1 Mate in 1").
  return out.sort((a, b) => a.page - b.page || a.k - b.k).map(({ page, title }) => ({ page, title }))
}

/** The book's sections from its printed table of contents, or none. */
export function readContents(pages: PageText[]): Section[] {
  const toc = readToc(pages)
  return toc.entries.length ? locateToc(pages, toc.entries, toc.pages) : []
}

/**
 * The running head of each page, without what repeats on nearly every page (the book's title before the section's,
 * as one line: "5334 Problems, Combinations & Games 2.2 Combinations #2 (451-3514)"), the page number, or a head that
 * alternates with the section's (the book's title on every left-hand page).
 */
export function runningHeads(pages: PageText[]): Map<number, string> {
  const raw = new Map<number, string>()
  pages.forEach((page, i) => {
    const top = page[0]
    if (!top || !(top.top <= 0.07)) return
    const text = top.lines.join(' ').replace(/\s+/g, ' ').trim()
    if (/\p{L}/u.test(text)) raw.set(i + 1, text)
  })
  const total = raw.size
  if (!total) return new Map()

  // The longest run of words that starts (or ends) nearly every head: the book's title.
  const common = (end: boolean) => {
    const counts = new Map<string, number>()
    for (const h of raw.values()) {
      const w = h.split(' ')
      for (let k = 1; k <= w.length; k++) {
        const part = (end ? w.slice(w.length - k) : w.slice(0, k)).join(' ')
        counts.set(part, (counts.get(part) ?? 0) + 1)
      }
    }
    let best = ''
    for (const [part, c] of counts) if (c >= total * 0.7 && part.length > best.length) best = part
    return best
  }
  const pre = common(false)
  const post = common(true)
  const trimmed = new Map<number, string>()
  for (const [p, h] of raw) {
    let s = h
    if (pre && s.startsWith(pre + ' ')) s = s.slice(pre.length + 1)
    else if (pre && s === pre) s = ''
    if (post && s.endsWith(' ' + post)) s = s.slice(0, -post.length - 1)
    else if (post && s === post) s = ''
    trimmed.set(p, s.trim())
  }

  // The page number, at either end of the head: a number that keeps step with the PDF's page ("Easy Exercises 45"
  // on page 46), not one of the title ("1.1 Mate in 1").
  const folio = (re: RegExp) => {
    const deltas = new Map<number, number>()
    let n = 0
    for (const [p, s] of trimmed) {
      const m = s.match(re)
      if (!m) continue
      n++
      deltas.set(p - Number(m[1]), (deltas.get(p - Number(m[1])) ?? 0) + 1)
    }
    const [d, c] = [...deltas].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
    return n >= 3 && c >= n * 0.5 ? d : null
  }
  const lead = folio(/^(\d+)\s/)
  const tail = folio(/\s(\d+)$/)
  const heads = new Map<number, string>()
  for (const [p, h] of trimmed) {
    let s = h
    if (lead !== null) s = s.replace(/^(\d+)\s+/, (all, d) => (p - Number(d) === lead ? '' : all))
    if (tail !== null) s = s.replace(/\s+(\d+)$/, (all, d) => (p - Number(d) === tail ? '' : all))
    if (/\p{L}/u.test(s)) heads.set(p, tidyTitle(s))
  }

  // A head on every other page opposite more than one other (the book's title opposite each chapter's) is no
  // section of its own.
  const counts = new Map<string, number>()
  const alternating = new Map<string, number>()
  const opposite = new Map<string, Set<string>>()
  for (const [p, h] of heads) {
    counts.set(h, (counts.get(h) ?? 0) + 1)
    const next = heads.get(p + 1)
    if (next && next !== h && heads.get(p + 2) === h) {
      alternating.set(h, (alternating.get(h) ?? 0) + 1)
      opposite.set(h, (opposite.get(h) ?? new Set()).add(next))
    }
  }
  for (const [p, h] of heads) {
    const c = counts.get(h)!
    if (c >= 4 && (alternating.get(h) ?? 0) >= c * 0.6 && (opposite.get(h)?.size ?? 0) >= 2) heads.delete(p)
  }
  return heads
}
