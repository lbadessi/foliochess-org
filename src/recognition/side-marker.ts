// The side-to-move marker some books print beside a diagram, read from the page picture (not its text: the marker
// is often a drawing or a symbol-font glyph that has no meaning as text).
//
// What books print, checked against their solutions:
//   The Woodpecker Method (Quality Chess): a filled ▼ at the board's top right = Black to move,
//     an outlined △ at its bottom right = White to move (1,144 diagrams, every one marked).
//   Polgár, Chess: 5334 Problems (LaTeX skak): a grey-filled square at the top right (arrow down) = Black,
//     an empty square at the bottom right (arrow up) = White.
// So the meaning is in the fill: a filled (or grey) triangle or square is Black, an outlined one is White. Where it
// sits (Black's at the top, White's at the bottom) and where a triangle points agree with that in both books, and
// only add to or take from the confidence; they never decide the side on their own.
//
// Pure functions on a grayscale picture of the page, so they can be tested in Node on real page renders.
import type { MarkerReading, Side } from '../chess/types'

export interface GrayImage {
  /** Luminance 0 (black) .. 255 (white), row by row. */
  data: ArrayLike<number>
  width: number
  height: number
}

/** A box in pixels of the picture: x0,y0 inclusive, x1,y1 exclusive. */
export interface PxBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** A marker found beside a board, and where (in pixels of the picture). */
export interface SideMarker extends Omit<MarkerReading, 'doubt'> {
  box: PxBox
}

export interface MarkerSearch {
  /** The board's marker; null when none was found. */
  marker: SideMarker | null
  /** Every marker-like shape found beside the board (for audits). */
  candidates: SideMarker[]
  /** Why there is no usable side: 'none', 'unclear' (a marker whose fill can't be told), 'conflict' (two markers disagree). */
  doubt?: 'none' | 'unclear' | 'conflict'
}

/** A marker read at least this surely sets the side to move. */
export const MARKER_TRUST = 0.6

/** Grayscale from canvas RGBA. */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = (rgba[4 * i] * 299 + rgba[4 * i + 1] * 587 + rgba[4 * i + 2] * 114) / 1000
  return { data, width, height }
}

/**
 * Looks for the marker beside every board on a page. Each board's marker is searched for on its own (see
 * findSideMarker); then the page's convention settles doubts: a book prints its markers the same way throughout, so
 * when most boards on the page have a clear marker of one kind on one side (a triangle on the right), a shape of
 * another kind or on the other side (a circled problem number's digit on the left) counts for less.
 * @param boards where each board's 8x8 squares are (roughly: the frame is found here)
 */
export function findSideMarkers(img: GrayImage, boards: PxBox[]): MarkerSearch[] {
  const framed = boards.map((b) => framedBoard(img, b))
  const found = framed.map((b, i) => candidatesFor(img, b, framed.filter((_, j) => j !== i)))
  const votes = new Map<string, number>()
  let voters = 0
  for (const cs of found) {
    const best = cs.find((m) => m.side && m.confidence >= MARKER_TRUST)
    if (!best) continue
    voters++
    votes.set(kind(best), (votes.get(kind(best)) ?? 0) + 1)
  }
  const [top, n] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  const convention = voters >= 2 && n >= 0.6 * voters ? top : null
  return found.map((cs) =>
    settle(convention ? cs.map((m) => (kind(m) === convention ? m : { ...m, confidence: round2(Math.max(0, m.confidence - 0.4)) })) : cs),
  )
}

/**
 * Looks for the marker beside one board.
 * @param board where the board's 8x8 squares are (roughly: the frame is found here)
 * @param others the other boards on the same page: a mark nearer to one of them is that board's, never this one's
 */
export function findSideMarker(img: GrayImage, board: PxBox, others: PxBox[] = []): MarkerSearch {
  return settle(candidatesFor(img, framedBoard(img, board), others.map((o) => framedBoard(img, o))))
}

const framedBoard = (img: GrayImage, b: PxBox) => {
  const s = (b.x1 - b.x0) / 8
  return s >= 4 ? frame(img, b, s) : b
}

const kind = (m: SideMarker) => `${m.shape} ${m.beside}`

function candidatesFor(img: GrayImage, board: PxBox, others: PxBox[]): SideMarker[] {
  const s = (board.x1 - board.x0) / 8
  if (!(s >= 4)) return []
  const left = Math.round(board.x0)
  const right = Math.round(board.x1)
  const candidates: SideMarker[] = []
  for (const beside of ['right', 'left'] as const) {
    const zone = sideZone(img, board, left, right, s, beside, others)
    if (!zone) continue
    for (const m of markersIn(img, zone, board, s, beside)) {
      // Spatial ownership: the shape must be nearer this board than any other board on the page.
      const c = { x: (m.box.x0 + m.box.x1) / 2, y: (m.box.y0 + m.box.y1) / 2 }
      const mine = distance(c, board)
      if (others.some((o) => distance(c, o) < mine)) continue
      candidates.push(m)
    }
  }
  return candidates.sort((a, b) => b.confidence - a.confidence)
}

/** One board's answer from its candidates. */
function settle(found: SideMarker[]): MarkerSearch {
  const candidates = [...found].sort((a, b) => b.confidence - a.confidence)
  // Two trusted readings that disagree cancel out; a weak stray shape doesn't outvote a clear marker.
  const sure = candidates.filter((m) => m.side && m.confidence >= MARKER_TRUST)
  if (sure.some((m) => m.side !== sure[0].side)) return { marker: { ...sure[0], side: null, confidence: 0.2 }, candidates, doubt: 'conflict' }
  if (sure.length) return { marker: sure[0], candidates }
  if (candidates.length) return { marker: candidates[0], candidates, doubt: candidates[0].side ? undefined : 'unclear' }
  return { marker: null, candidates, doubt: 'none' }
}

const lum = (img: GrayImage, x: number, y: number) => img.data[y * img.width + x]

/**
 * The board as its frame shows it. The box a recognizer gives can be off by a square or so (it then reads the
 * marker's column as the board's last file), so the frame is looked for within 2.5 squares of each side: a pair of
 * lines, dark down (or across) the middle of the board and eight squares apart, nearest the box. A column rule beside
 * the board is not taken for its frame: with the frame's other side it does not make eight squares. Without a frame
 * (or with a box too far out to find it), the box is kept.
 */
function frame(img: GrayImage, b: PxBox, s: number): PxBox {
  const reach = 2.5 * s
  const span = (from: number, to: number, size: number) => [Math.max(0, Math.round(from)), Math.min(size, Math.round(to))]
  const lines = (from: number, to: number, size: number, dark: (k: number) => boolean) => {
    const out: number[] = []
    const [a, z] = span(from, to, size)
    for (let k = a; k < z; k++) if (dark(k)) out.push(k)
    return out
  }
  const pair = (lo: number[], hi: number[], near0: number, near1: number) => {
    let best: [number, number] | null = null
    let score = Infinity
    for (const a of lo)
      for (const z of hi) {
        const off = Math.abs(z + 1 - a - 8 * s)
        if (z <= a || off > 0.04 * 8 * s + 2) continue
        const sc = off + 0.1 * (Math.abs(a - near0) + Math.abs(z + 1 - near1))
        if (sc < score) {
          score = sc
          best = [a, z + 1]
        }
      }
    return best
  }
  // Columns dark down the middle three squares, then rows dark across them (between the columns found).
  const [ya, yz] = span(b.y0 + reach, b.y1 - reach, img.height)
  const column = (x: number) => {
    if (yz <= ya) return false
    let n = 0
    for (let y = ya; y < yz; y++) if (lum(img, x, y) < 128) n++
    return n > 0.9 * (yz - ya)
  }
  const xs = pair(lines(b.x0 - reach, b.x0 + reach, img.width, column), lines(b.x1 - reach, b.x1 + reach, img.width, column), b.x0, b.x1)
  const [x0, x1] = xs ?? [b.x0, b.x1]
  const [xa, xz] = span(x0 + reach, x1 - reach, img.width)
  const row = (y: number) => {
    if (xz <= xa) return false
    let n = 0
    for (let x = xa; x < xz; x++) if (lum(img, x, y) < 128) n++
    return n > 0.9 * (xz - xa)
  }
  const ys = pair(lines(b.y0 - reach, b.y0 + reach, img.height, row), lines(b.y1 - reach, b.y1 + reach, img.height, row), b.y0, b.y1)
  const [y0, y1] = ys ?? [b.y0, b.y1]
  return { x0, y0, x1, y1 }
}

/** The strip beside the board where a marker can be: up to 1.8 squares out, from just above the board to just below it,
 *  and never past the halfway line to a neighbouring board. */
function sideZone(img: GrayImage, b: PxBox, left: number, right: number, s: number, beside: 'left' | 'right', others: PxBox[]): PxBox | null {
  let y0 = Math.max(0, Math.floor(b.y0 - 0.6 * s))
  let y1 = Math.min(img.height, Math.ceil(b.y1 + 0.6 * s))
  let x0 = beside === 'right' ? right + 1 : Math.max(0, Math.floor(left - 1.8 * s))
  let x1 = beside === 'right' ? Math.min(img.width, Math.ceil(right + 1.8 * s)) : left - 1
  for (const o of others) {
    const vertical = o.y0 < y1 && o.y1 > y0
    const horizontal = o.x0 < x1 && o.x1 > x0
    if (vertical && beside === 'right' && o.x0 >= right) x1 = Math.min(x1, Math.floor((right + o.x0) / 2))
    if (vertical && beside === 'left' && o.x1 <= left) x0 = Math.max(x0, Math.ceil((left + o.x1) / 2))
    if (horizontal && o.y0 >= b.y1) y1 = Math.min(y1, Math.floor((b.y1 + o.y0) / 2))
    if (horizontal && o.y1 <= b.y0) y0 = Math.max(y0, Math.ceil((b.y0 + o.y1) / 2))
  }
  return x1 - x0 >= 3 && y1 - y0 >= 3 ? { x0, y0, x1, y1 } : null
}

function distance(p: { x: number; y: number }, b: PxBox) {
  const dx = Math.max(b.x0 - p.x, 0, p.x - b.x1)
  const dy = Math.max(b.y0 - p.y, 0, p.y - b.y1)
  return Math.hypot(dx, dy)
}

/** The ink shapes in a zone that are triangles or squares of a marker's size. */
function markersIn(img: GrayImage, z: PxBox, board: PxBox, s: number, beside: 'left' | 'right'): SideMarker[] {
  const w = z.x1 - z.x0
  const h = z.y1 - z.y0
  // Paper and ink levels of this zone (a scan's paper is not white). The zone is mostly paper: its median is the
  // paper's level, noise and all.
  const hist = new Array<number>(256).fill(0)
  for (let y = z.y0; y < z.y1; y++) for (let x = z.x0; x < z.x1; x++) hist[lum(img, x, y)]++
  const level = (share: number) => {
    let n = 0
    for (let v = 0; v < 256; v++) if ((n += hist[v]) >= share * w * h) return v
    return 255
  }
  const paper = level(0.5)
  const dark = level(0.002)
  if (paper - dark < 60) return []
  // Ink is what is darker than halfway to the darkest ink. On a grainy scan a thin or small sign is grey, not black,
  // and halfway would break it into specks: there the cut moves up toward the paper (staying clear of the paper's
  // own grain), and the one-pixel breaks left in a thin outline are closed.
  const grain = paper - level(0.3)
  const grainy = grain > 0.04 * (paper - dark)
  const cut = grainy ? paper - Math.max(0.3 * (paper - dark), 3 * grain) : paper - 0.5 * (paper - dark)
  let ink: Uint8Array = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ink[y * w + x] = lum(img, z.x0 + x, z.y0 + y) < cut ? 1 : 0
  if (grainy) ink = close(ink, w, h)

  // Label every 8-connected shape first (a shape's surroundings are checked against all the others).
  const seen = new Int32Array(w * h)
  const shapes: { label: number; px: number[]; bx0: number; by0: number; bx1: number; by1: number }[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (!ink[start] || seen[start]) continue
    const label = shapes.length + 1
    const px: number[] = []
    seen[start] = label
    stack.push(start)
    let bx0 = w, by0 = h, bx1 = 0, by1 = 0
    while (stack.length) {
      const i = stack.pop()!
      px.push(i)
      const x = i % w
      const y = (i - x) / w
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (ink[j] && !seen[j]) {
            seen[j] = label
            stack.push(j)
          }
        }
    }
    shapes.push({ label, px, bx0, by0, bx1, by1 })
  }

  const out: SideMarker[] = []
  for (const { label, px, bx0, by0, bx1, by1 } of shapes) {
    const bw = bx1 - bx0 + 1
    const bh = by1 - by0 + 1
    // A marker is a small, compact sign: about a quarter of a square to a square across (Polgár's is 0.3, the
    // Woodpecker's 0.55); specks and full stops are smaller.
    if (Math.min(bw, bh) < Math.max(5, 0.22 * s) || Math.max(bw, bh) > 1.15 * s) continue
    if (Math.max(bw, bh) / Math.min(bw, bh) > 1.6) continue
    const m = readShape(img, px, w, { x0: bx0, y0: by0, x1: bx1 + 1, y1: by1 + 1 }, z, paper, dark)
    if (!m) continue
    const box = { x0: z.x0 + bx0, y0: z.y0 + by0, x1: z.x0 + bx1 + 1, y1: z.y0 + by1 + 1 }
    const cy = (box.y0 + box.y1) / 2
    const third = (board.y1 - board.y0) / 3
    const lvl = cy < board.y0 + third ? 'top' : cy > board.y1 - third ? 'bottom' : 'middle'
    const side: Side | null = m.fill === 'filled' ? 'b' : m.fill === 'outlined' ? 'w' : null
    // Both books put Black's marker level with Black's side of the board (the top) and White's at the bottom, and
    // point a triangle the way the side's pawns go (▼ Black, △ White). Agreement raises confidence; disagreement
    // lowers it, but the fill alone decides the side.
    // Markers are a third of a square or more; a smaller shape may be a speck, a full stop or a bit of a letter.
    const size = Math.min(1, Math.max(0, (Math.min(bw, bh) / s - 0.22) / 0.13))
    let conf = 0.45 + 0.2 * m.quality + 0.25 * m.fillClarity - 0.3 * (1 - size)
    // A marker stands alone; a shape with other ink close around it is more likely part of a word or a figure.
    const r = Math.max(2, Math.round(0.25 * Math.max(bw, bh)))
    let near = 0
    for (let y = Math.max(0, by0 - r); y <= Math.min(h - 1, by1 + r); y++)
      for (let x = Math.max(0, bx0 - r); x <= Math.min(w - 1, bx1 + r); x++) if (ink[y * w + x] && seen[y * w + x] !== label) near++
    if (near > 1) conf -= 0.35
    // Nor is it inside another shape (the digits of a circled problem number, run together on a poor scan).
    if (enclosedBy(seen, w, h, (bx0 + bx1) >> 1, (by0 + by1) >> 1, label, Math.ceil(1.2 * s))) continue
    if (side) {
      const expected = side === 'b' ? 'top' : 'bottom'
      if (lvl === expected) conf += 0.1
      else if (lvl !== 'middle') conf -= 0.15
      if (m.pointing === (side === 'b' ? 'down' : 'up')) conf += 0.05
      else if (m.pointing === (side === 'b' ? 'up' : 'down')) conf -= 0.1
      // No book seen points its marker sideways.
      if (m.pointing === 'left' || m.pointing === 'right') conf -= 0.1
    } else conf = Math.min(conf, 0.4)
    out.push({ shape: m.shape, fill: m.fill, pointing: m.pointing, side, beside, level: lvl, confidence: round2(Math.max(0, Math.min(1, conf))), box })
  }
  return out
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** True when walking left, right, up and down from (x, y), past shape `own`, meets one same other shape each way. */
function enclosedBy(labels: Int32Array, w: number, h: number, x: number, y: number, own: number, reach: number): boolean {
  let around = 0
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let hit = 0
    for (let k = 1; k <= reach; k++) {
      const nx = x + dx * k
      const ny = y + dy * k
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) break
      const l = labels[ny * w + nx]
      if (l && l !== own) {
        hit = l
        break
      }
    }
    if (!hit || (around && hit !== around)) return false
    around = hit
  }
  return true
}

/** Morphological closing with a 3x3 square: grows the ink by a pixel, then shrinks it back. */
function close(m: Uint8Array, w: number, h: number): Uint8Array {
  const pass = (src: Uint8Array, grow: boolean) => {
    const out = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let any = false
        let all = true
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            const v = nx >= 0 && ny >= 0 && nx < w && ny < h ? src[ny * w + nx] : grow ? 0 : 1
            if (v) any = true
            else all = false
          }
        out[y * w + x] = (grow ? any : all) ? 1 : 0
      }
    return out
  }
  return pass(pass(m, true), false)
}


interface Shape {
  shape: 'triangle' | 'square'
  pointing: SideMarker['pointing']
  fill: SideMarker['fill']
  /** 0..1: how cleanly the outline fits the shape. */
  quality: number
  /** 0..1: how far the inside is from the filled/outlined boundary. */
  fillClarity: number
}

/** Classifies one ink shape: its filled outline (holes closed) must be a triangle or a square; its inside says filled or not. */
function readShape(img: GrayImage, px: number[], zw: number, b: PxBox, z: PxBox, paper: number, dark: number): Shape | null {
  const w = b.x1 - b.x0
  const h = b.y1 - b.y0
  // Mask with a one-pixel border, so the outside is connected around the shape.
  const W = w + 2
  const H = h + 2
  const m = new Uint8Array(W * H)
  for (const i of px) {
    const x = i % zw
    const y = (i - x) / zw
    m[(y - b.y0 + 1) * W + (x - b.x0 + 1)] = 1
  }
  // Solid: everything the outside can't reach (the ink and the holes it closes).
  const outside = new Uint8Array(W * H)
  const st = [0]
  outside[0] = 1
  while (st.length) {
    const i = st.pop()!
    const x = i % W
    const y = (i - x) / W
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const j = ny * W + nx
      if (!outside[j] && !m[j]) {
        outside[j] = 1
        st.push(j)
      }
    }
  }
  const solid = (x: number, y: number) => !outside[(y + 1) * W + (x + 1)]
  let area = 0
  const rowW: number[] = []
  const colW: number[] = new Array(w).fill(0)
  let rowConvex = 0
  let rowSpan = 0
  for (let y = 0; y < h; y++) {
    let n = 0, first = -1, last = -1
    for (let x = 0; x < w; x++)
      if (solid(x, y)) {
        n++
        colW[x]++
        if (first < 0) first = x
        last = x
      }
    rowW.push(n)
    area += n
    rowConvex += n
    rowSpan += first < 0 ? 0 : last - first + 1
  }
  let colConvex = 0
  let colSpan = 0
  for (let x = 0; x < w; x++) {
    let first = -1, last = -1
    for (let y = 0; y < h; y++)
      if (solid(x, y)) {
        if (first < 0) first = y
        last = y
      }
    colConvex += colW[x]
    colSpan += first < 0 ? 0 : last - first + 1
  }
  // A triangle or square has no notches: every row and column of it is one run.
  if (rowConvex / rowSpan < 0.9 || colConvex / colSpan < 0.9) return null
  const fillRatio = area / (w * h)

  let shape: Shape['shape'] | null = null
  let pointing: Shape['pointing'] = null
  let quality = 0
  if (fillRatio >= 0.86 && Math.max(w, h) / Math.min(w, h) <= 1.3) {
    // A square: its four corners are there (a circle's or a letter's are not).
    const k = Math.max(1, Math.round(0.2 * Math.min(w, h)))
    const corner = (cx: number, cy: number) => {
      let n = 0
      for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) if (solid(cx ? w - 1 - x : x, cy ? h - 1 - y : y)) n++
      return n / (k * k)
    }
    const corners = Math.min(corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1))
    if (corners >= 0.6) {
      shape = 'square'
      quality = Math.min(1, (fillRatio - 0.86) / 0.12) * 0.5 + corners * 0.5
    }
  } else if (fillRatio >= 0.36 && fillRatio <= 0.72) {
    // A triangle: its width grows evenly from a tip to a full base, down the rows (▲▼) or across the columns (◀▶).
    // The line is fitted to the inner rows (the outermost row of a small, noisy or anti-aliased shape is ragged),
    // and the tip and base are read off the line at the shape's two ends.
    const along = (widths: number[], full: number) => {
      const n = widths.length
      const trim = n >= 7 ? 1 : 0
      const fit = linearFit(widths.slice(trim, n - trim))
      if (!fit) return null
      // A trimmed end row may be ragged, but not fall away from the line (the foot of a 7, the stem of a 4).
      for (const i of trim ? [0, n - 1] : []) if (Math.abs(widths[i] - fit.at(i - trim)) > Math.max(2, 0.3 * full)) return null
      const head = fit.at(-trim - 0.5)
      const tail = fit.at(n - trim - 0.5)
      const narrow = Math.min(head, tail)
      const wide = Math.max(head, tail)
      if (narrow > 0.35 * full || wide < 0.7 * full) return null
      return { r2: fit.r2, tipFirst: head < tail }
    }
    const rows = along(rowW, w)
    const cols = along(colW, h)
    const best = [rows && { ...rows, dir: rows.tipFirst ? 'up' : 'down' }, cols && { ...cols, dir: cols.tipFirst ? 'left' : 'right' }]
      .filter((t): t is NonNullable<typeof t> => !!t && t.r2 >= 0.85)
      .sort((a, b) => b.r2 - a.r2)[0]
    if (best) {
      shape = 'triangle'
      pointing = best.dir as Shape['pointing']
      quality = Math.min(1, (best.r2 - 0.85) / 0.13)
    }
  }
  if (!shape) return null

  // Filled or outlined: how dark the shape's core is: the pixels deepest inside it, found by peeling the outline
  // off layer by layer until one more layer would leave nothing (at least a few pixels are kept). A filled shape's
  // core is ink (Polgár's grey counts: it is well short of the paper), an outlined one's is paper, however thin or
  // thick the outline and however noisy the scan.
  let core = new Uint8Array(W * H)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) core[(y + 1) * W + x + 1] = 1
  const count = (a: Uint8Array) => a.reduce((n, v) => n + v, 0)
  for (;;) {
    const next = new Uint8Array(W * H)
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x
        next[i] = core[i] && core[i - 1] && core[i + 1] && core[i - W] && core[i + W] ? 1 : 0
      }
    if (count(next) < 3) break
    core = next
  }
  let n = 0
  let sum = 0
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++)
      if (core[y * W + x]) {
        n++
        sum += (paper - lum(img, z.x0 + b.x0 + x - 1, z.y0 + b.y0 + y - 1)) / (paper - dark)
      }
  const darkness = sum / n
  const fill: Shape['fill'] = darkness >= 0.3 ? 'filled' : darkness <= 0.12 ? 'outlined' : 'unclear'
  const fillClarity = fill === 'filled' ? Math.min(1, (darkness - 0.3) / 0.3) : fill === 'outlined' ? Math.min(1, (0.12 - darkness) / 0.1 + 0.4) : 0
  return { shape, pointing, fill, quality, fillClarity: Math.max(0, fillClarity) }
}

/** A straight line through the values (index → value): its R² (1 = a perfectly even slope) and its value anywhere. */
function linearFit(v: number[]): { r2: number; at: (i: number) => number } | null {
  const n = v.length
  if (n < 3) return null
  const mx = (n - 1) / 2
  const my = v.reduce((a, b) => a + b, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (i - mx) * (v[i] - my)
    sxx += (i - mx) ** 2
    syy += (v[i] - my) ** 2
  }
  if (syy === 0) return null
  const slope = sxy / sxx
  return { r2: (sxy * sxy) / (sxx * syy), at: (i) => my + slope * (i - mx) }
}
