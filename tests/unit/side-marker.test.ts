// Side-to-move markers beside diagrams (src/recognition/side-marker.ts).   npm run test:unit
// The pages here are drawn in code after the two books the detector was built on (their own pages are copyrighted
// and stay out of the repo; tests/e2e/side_marker_ui.py and side_marker_audit.py run on the real PDFs):
//   The Woodpecker Method: filled ▼ at the board's top right = Black to move, outlined △ at the bottom right = White.
//   Polgár, Chess: 5334 Problems: grey square + arrow down at the top right = Black; empty square + arrow up = White.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { findSideMarker, findSideMarkers, MARKER_TRUST, type GrayImage, type PxBox } from '../../src/recognition/side-marker.ts'
import { sideNote, toFen, withMarker } from '../../src/chess/position.ts'
import type { Diagram } from '../../src/chess/types.ts'

// ---- a tiny rasterizer -------------------------------------------------------------------------------------------

type Pt = [number, number]
class Page implements GrayImage {
  data: Uint8Array
  width: number
  height: number
  constructor(width: number, height: number, paper = 255) {
    this.width = width
    this.height = height
    this.data = new Uint8Array(width * height).fill(paper)
  }
  set(x: number, y: number, v: number) {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.data[y * this.width + x] = Math.min(this.data[y * this.width + x], v)
  }
  rect(x0: number, y0: number, x1: number, y1: number, v = 0) {
    for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) this.set(x, y, v)
  }
  /** Filled polygon. */
  poly(pts: Pt[], v = 0) {
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++)
      for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) if (inside(pts, x + 0.5, y + 0.5)) this.set(x, y, v)
  }
  /** Polygon outline, `t` pixels thick. */
  outline(pts: Pt[], t: number, v = 0) {
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    for (let y = Math.floor(Math.min(...ys) - t); y <= Math.ceil(Math.max(...ys) + t); y++)
      for (let x = Math.floor(Math.min(...xs) - t); x <= Math.ceil(Math.max(...xs) + t); x++) {
        const d = Math.min(...pts.map((p, i) => segDist([x + 0.5, y + 0.5], p, pts[(i + 1) % pts.length])))
        if (d <= Math.max(1, t / 2) && inside(pts, x + 0.5, y + 0.5)) this.set(x, y, v)
      }
  }
  ring(cx: number, cy: number, r: number, t: number) {
    for (let y = Math.floor(cy - r - t); y <= cy + r + t; y++)
      for (let x = Math.floor(cx - r - t); x <= cx + r + t; x++) if (Math.abs(Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r) <= t / 2) this.set(x, y, 0)
  }
  /** A diagram: frame, hatched dark squares, a few pieces as blobs, rank numbers on the left. Returns the 8x8 box. */
  board(x0: number, y0: number, s: number): PxBox {
    const box = { x0, y0, x1: x0 + 8 * s, y1: y0 + 8 * s }
    for (let r = 0; r < 8; r++)
      for (let f = 0; f < 8; f++)
        if ((r + f) % 2)
          for (let k = 0; k < 2 * s; k += Math.max(3, s / 5))
            for (let i = 0; i < s; i++) {
              const x = x0 + f * s + i
              const y = y0 + r * s + (k - i)
              if (y >= y0 + r * s && y < y0 + (r + 1) * s) this.set(Math.round(x), Math.round(y), 90)
            }
    const t = Math.max(1, Math.round(s / 20))
    this.rect(x0 - t, y0 - t, box.x1 + t, y0)
    this.rect(x0 - t, box.y1, box.x1 + t, box.y1 + t)
    this.rect(x0 - t, y0, x0, box.y1)
    this.rect(box.x1, y0, box.x1 + t, box.y1)
    // Pieces: a king-ish blob on h8 and h1 (right next to where markers go) and a pawn on a2.
    for (const [f, r] of [[7, 0], [7, 7], [0, 6]]) this.poly(blob(x0 + f * s + s / 2, y0 + r * s + s / 2, s * 0.35))
    // Rank numbers: thin strokes like digits ("1", "4", "7").
    for (let r = 0; r < 8; r++) {
      const cx = x0 - 0.45 * s
      const cy = y0 + r * s + s / 2
      this.rect(cx, cy - 0.2 * s, cx + Math.max(1, s / 14), cy + 0.2 * s)
      if (r % 3 === 0) this.rect(cx - 0.12 * s, cy - 0.2 * s, cx + 0.1 * s, cy - 0.2 * s + Math.max(1, s / 14))
    }
    return box
  }
  /** Gaussian-ish grain and grey paper, like a scan. */
  scanned(noise: number, seed = 7): Page {
    let r = seed
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5
    for (let i = 0; i < this.data.length; i++) this.data[i] = clamp(25 + this.data[i] * 0.78 + noise * (rnd() + rnd()))
    return this
  }
  /** Half size (each pixel the mean of four): a low-resolution render. */
  half(): Page {
    const p = new Page(this.width >> 1, this.height >> 1)
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const at = (dx: number, dy: number) => this.data[(2 * y + dy) * this.width + 2 * x + dx]
        p.data[y * p.width + x] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4
      }
    return p
  }
}
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
function inside(pts: Pt[], x: number, y: number) {
  let c = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
function segDist(p: Pt, a: Pt, b: Pt) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
const blob = (cx: number, cy: number, r: number): Pt[] => Array.from({ length: 12 }, (_, i) => [cx + r * Math.cos((i * Math.PI) / 6), cy + r * 0.9 * Math.sin((i * Math.PI) / 6)])
const triangle = (cx: number, cy: number, size: number, down: boolean): Pt[] =>
  down ? [[cx - size / 2, cy - size * 0.43], [cx + size / 2, cy - size * 0.43], [cx, cy + size * 0.43]] : [[cx, cy - size * 0.43], [cx + size / 2, cy + size * 0.43], [cx - size / 2, cy + size * 0.43]]
const square = (cx: number, cy: number, size: number): Pt[] => [[cx - size / 2, cy - size / 2], [cx + size / 2, cy - size / 2], [cx + size / 2, cy + size / 2], [cx - size / 2, cy + size / 2]]

/** The Woodpecker's markers: ▼ level with the top rank, △ level with the bottom rank, 0.3 squares right of the board. */
function woodpecker(p: Page, b: PxBox, side: 'w' | 'b') {
  const s = (b.x1 - b.x0) / 8
  const cx = b.x1 + 0.6 * s
  if (side === 'b') p.poly(triangle(cx, b.y0 + 0.5 * s, 0.6 * s, true))
  else p.outline(triangle(cx, b.y1 - 0.5 * s, 0.6 * s, false), Math.max(1, s / 22))
}
/** Polgár's markers: a square 0.3 squares across with an arrow, Black's grey at the top, White's empty at the bottom. */
function polgar(p: Page, b: PxBox, side: 'w' | 'b') {
  const s = (b.x1 - b.x0) / 8
  const cx = b.x1 + 0.5 * s
  const q = 0.32 * s
  const t = Math.max(1, s / 30)
  if (side === 'b') {
    p.poly(square(cx, b.y0 + 0.4 * s, q), 128)
    p.outline(square(cx, b.y0 + 0.4 * s, q), t)
    p.rect(cx - t / 2, b.y0 + 0.4 * s + q, cx + t / 2, b.y0 + 1.4 * s) // the arrow
  } else {
    p.outline(square(cx, b.y1 - 0.4 * s, q), t)
    p.rect(cx - t / 2, b.y1 - 1.4 * s, cx + t / 2, b.y1 - 0.4 * s - q)
  }
}

const sides = (p: GrayImage, boards: PxBox[]) => findSideMarkers(p, boards).map((r) => (r.marker && r.marker.confidence >= MARKER_TRUST ? r.marker.side : null))

// ---- the two books' markers ----------------------------------------------------------------------------------------

test('Woodpecker: filled ▼ at the top right is Black to move, outlined △ at the bottom right is White', () => {
  const p = new Page(780, 420)
  const a = p.board(40, 40, 36)
  const b = p.board(400, 40, 36)
  woodpecker(p, a, 'b')
  woodpecker(p, b, 'w')
  const [ra, rb] = findSideMarkers(p, [a, b])
  assert.deepEqual(
    { shape: ra.marker?.shape, fill: ra.marker?.fill, pointing: ra.marker?.pointing, side: ra.marker?.side, level: ra.marker?.level, beside: ra.marker?.beside },
    { shape: 'triangle', fill: 'filled', pointing: 'down', side: 'b', level: 'top', beside: 'right' },
  )
  assert.deepEqual(
    { shape: rb.marker?.shape, fill: rb.marker?.fill, pointing: rb.marker?.pointing, side: rb.marker?.side, level: rb.marker?.level },
    { shape: 'triangle', fill: 'outlined', pointing: 'up', side: 'w', level: 'bottom' },
  )
  assert.ok(ra.marker!.confidence >= 0.9 && rb.marker!.confidence >= 0.9)
})

test('Polgár: grey square (arrow down) at the top is Black, empty square (arrow up) at the bottom is White', () => {
  const p = new Page(780, 420)
  const a = p.board(40, 40, 36)
  const b = p.board(400, 40, 36)
  polgar(p, a, 'b')
  polgar(p, b, 'w')
  const [ra, rb] = findSideMarkers(p, [a, b])
  assert.equal(ra.marker?.shape, 'square')
  assert.equal(ra.marker?.fill, 'filled') // grey counts as filled
  assert.equal(ra.marker?.side, 'b')
  assert.equal(rb.marker?.shape, 'square')
  assert.equal(rb.marker?.fill, 'outlined')
  assert.equal(rb.marker?.side, 'w')
})

test('six diagrams in two columns: each board gets its own marker, none borrowed from a neighbour', () => {
  const p = new Page(820, 1200)
  const want: ('w' | 'b')[] = ['b', 'w', 'w', 'b', 'w', 'b']
  const boards: PxBox[] = []
  for (let i = 0; i < 6; i++) {
    const b = p.board(60 + (i >> 1 ? 0 : 0) + (i % 2) * 390, 60 + Math.floor(i / 2) * 370, 38)
    boards.push(b)
    woodpecker(p, b, want[i])
    // The circled problem number left of each board (a ring with a digit in it).
    p.ring(b.x0 - 32, b.y0 + 14, 13, 2)
    p.poly(triangle(b.x0 - 32, b.y0 + 14, 9, true))
  }
  assert.deepEqual(sides(p, boards), want)
})

test('a board without a marker gets none, even with a neighbour\'s marker close by', () => {
  const p = new Page(760, 420)
  const a = p.board(40, 40, 36)
  const b = p.board(400, 40, 36) // a's ▼ is 0.3 squares from a, 1.4 from b: within reach of both
  woodpecker(p, a, 'b')
  const [ra, rb] = findSideMarkers(p, [a, b])
  assert.equal(ra.marker?.side, 'b')
  assert.equal(rb.marker, null)
  assert.equal(rb.doubt, 'none')
})

test('a page with no markers at all', () => {
  const p = new Page(700, 420)
  const boards = [p.board(40, 40, 36), p.board(400, 40, 36)]
  assert.deepEqual(sides(p, boards), [null, null])
})

test('small and large diagrams, markers at different places beside them', () => {
  for (const s of [14, 22, 60]) {
    const p = new Page(Math.round(30 * s), Math.round(11 * s))
    const a = p.board(2.5 * s, 1.5 * s, s)
    const b = p.board(16 * s, 1.5 * s, s)
    // A Black marker on the LEFT of the board (clear of the rank numbers), level with the top; a White one on the
    // right, half way down.
    p.poly(triangle(a.x0 - 1.2 * s, a.y0 + 0.4 * s, 0.6 * s, true))
    p.outline(triangle(b.x1 + 0.7 * s, b.y0 + 4 * s, 0.6 * s, false), Math.max(1, s / 22))
    assert.deepEqual(sides(p, [a, b]), ['b', 'w'], `square size ${s}px`)
  }
})

test('a low-resolution, grainy scan', () => {
  const p = new Page(1560, 840)
  const boards = [p.board(80, 80, 72), p.board(800, 80, 72)]
  woodpecker(p, boards[0], 'w')
  polgar(p, boards[1], 'b')
  const scan = p.half().scanned(22)
  const half = boards.map((b) => ({ x0: b.x0 / 2, y0: b.y0 / 2, x1: b.x1 / 2, y1: b.y1 / 2 }))
  assert.deepEqual(sides(scan, half), ['w', 'b'])
})

test('an ambiguous marker is recorded but not trusted: a half-filled triangle, and two markers that disagree', () => {
  const p = new Page(780, 420)
  const a = p.board(40, 40, 36)
  const b = p.board(400, 40, 36)
  const s = 36
  // a: a triangle filled with light hatching: neither clearly filled nor clearly outlined.
  const tri = triangle(a.x1 + 0.6 * s, a.y1 - 0.5 * s, 0.7 * s, false)
  p.poly(tri, 205)
  p.outline(tri, 2)
  // b: both a ▼ and a △.
  woodpecker(p, b, 'b')
  woodpecker(p, b, 'w')
  const [ra, rb] = findSideMarkers(p, [a, b])
  assert.equal(ra.marker?.side ?? null, null)
  assert.equal(ra.doubt, 'unclear')
  assert.ok(ra.marker!.confidence < MARKER_TRUST)
  assert.equal(rb.marker?.side, null)
  assert.equal(rb.doubt, 'conflict')
})

test('signs that are not markers: circles, rings with digits, arrows, letters, text', () => {
  const p = new Page(700, 420)
  const a = p.board(40, 40, 36)
  const s = 36
  p.ring(a.x1 + 0.7 * s, a.y0 + 0.5 * s, 0.3 * s, 2) // a circle
  p.rect(a.x1 + 0.6 * s, a.y0 + 2 * s, a.x1 + 0.65 * s, a.y0 + 3.5 * s) // an arrow's shaft
  p.poly([[a.x1 + 0.4 * s, a.y0 + 2 * s], [a.x1 + 0.85 * s, a.y0 + 2 * s], [a.x1 + 0.62 * s, a.y0 + 1.7 * s]]) // its head, alone and tiny
  p.poly(blob(a.x1 + 0.7 * s, a.y0 + 5 * s, 0.3 * s)) // a round dot
  // An "H" and an "L".
  p.rect(a.x1 + 0.4 * s, a.y1 - 1.2 * s, a.x1 + 0.5 * s, a.y1 - 0.6 * s)
  p.rect(a.x1 + 0.8 * s, a.y1 - 1.2 * s, a.x1 + 0.9 * s, a.y1 - 0.6 * s)
  p.rect(a.x1 + 0.4 * s, a.y1 - 0.95 * s, a.x1 + 0.9 * s, a.y1 - 0.85 * s)
  p.rect(a.x1 + 1.1 * s, a.y1 - 1.2 * s, a.x1 + 1.2 * s, a.y1 - 0.6 * s)
  p.rect(a.x1 + 1.1 * s, a.y1 - 0.7 * s, a.x1 + 1.5 * s, a.y1 - 0.6 * s)
  const r = findSideMarker(p, a)
  assert.ok(!r.marker || r.marker.confidence < MARKER_TRUST, JSON.stringify(r.candidates))
})

// ---- the side reaches the position --------------------------------------------------------------------------------

const diagram = (placement: string, over: Partial<Diagram> = {}): Diagram => ({
  id: 'd', bookHash: 'h', page: 1, rect: { x: 0, y: 0, w: 1, h: 1 }, placement, orientation: 'white', sideToMove: 'w',
  sideSource: 'default', minConfidence: 1, confidences: [], corrected: false, createdAt: 0, updatedAt: 0, ...over,
})
// Hamppe – Steinitz, Vienna 1860 (The Woodpecker Method, exercise 1): Black to move (30...Rxh2+!).
const HAMPPE = 'r6r/1pp3k1/1b6/p2P1p2/P1N1pn2/2P2PP1/BP5P/4RR1K'

test('a trusted Black marker makes the FEN "b" and only Black can move first', () => {
  const m = findSideMarkers((() => { const p = new Page(420, 420); woodpecker(p, p.board(40, 40, 36), 'b'); return p })(), [{ x0: 40, y0: 40, x1: 328, y1: 328 }])[0]
  assert.equal(m.marker?.side, 'b')
  const { box: _b, ...reading } = m.marker!
  const d = withMarker(diagram(HAMPPE), reading, MARKER_TRUST)
  assert.equal(d.sideToMove, 'b')
  assert.equal(d.sideSource, 'marker')
  assert.equal(d.placement, HAMPPE, 'the pieces are untouched')
  const fen = toFen(d.placement, d.sideToMove)
  assert.equal(fen.split(' ')[1], 'b')
  const game = new Chess(fen)
  const moves = game.moves({ verbose: true })
  assert.ok(moves.length > 0 && moves.every((mv) => mv.color === 'b'))
  assert.ok(game.moves().includes('Rxh2+'), 'the solution 30...Rxh2+ is a legal first move')
  assert.match(sideNote(d), /^Black to move \(▼/)
})

test('a White marker makes the FEN "w"; an untrusted or unclear one changes nothing but is noted', () => {
  const white = withMarker(diagram(HAMPPE, { sideToMove: 'b', sideSource: 'check' }), { shape: 'triangle', fill: 'outlined', pointing: 'up', side: 'w', beside: 'right', level: 'bottom', confidence: 0.95 }, MARKER_TRUST)
  assert.equal(toFen(white.placement, white.sideToMove).split(' ')[1], 'w')
  assert.ok(new Chess(toFen(white.placement, white.sideToMove)).moves({ verbose: true }).every((mv) => mv.color === 'w'))
  const weak = withMarker(diagram(HAMPPE), { shape: 'triangle', fill: 'filled', pointing: 'down', side: 'b', beside: 'right', level: 'top', confidence: 0.5 }, MARKER_TRUST)
  assert.equal(weak.sideToMove, 'w')
  assert.equal(weak.sideSource, 'default')
  const unclear = withMarker(diagram(HAMPPE), { shape: 'triangle', fill: 'unclear', pointing: 'up', side: null, beside: 'right', level: 'bottom', confidence: 0.4, doubt: 'unclear' }, MARKER_TRUST)
  assert.equal(unclear.sideToMove, 'w')
  assert.match(sideNote(unclear), /marker unclear/)
})

test('a marker never overrides the user or the game score, but does a caption', () => {
  const b = { shape: 'triangle', fill: 'filled', pointing: 'down', side: 'b', beside: 'right', level: 'top', confidence: 1 } as const
  for (const sideSource of ['user', 'moves'] as const) {
    const d = withMarker(diagram(HAMPPE, { sideSource }), b, MARKER_TRUST)
    assert.equal(d.sideToMove, 'w', sideSource)
    assert.equal(d.marker?.side, 'b', 'the reading is still kept')
  }
  assert.equal(withMarker(diagram(HAMPPE, { corrected: true }), b, MARKER_TRUST).sideToMove, 'w')
  const captioned = withMarker(diagram(HAMPPE, { sideSource: 'caption' }), b, MARKER_TRUST)
  assert.deepEqual([captioned.sideToMove, captioned.sideSource], ['b', 'marker'])
})
