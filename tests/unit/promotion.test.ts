// Pawn promotion: the reader picks the piece; nothing defaults to a queen.   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { needsPromotion, pickerCells, PROMOTION_PIECES } from '../../src/chess/promotion.ts'
import { startAttempt, tryMove } from '../../src/puzzles/trainer.ts'
import { buildPgn } from '../../src/chess/pgn.ts'
import { lichessAnalysisUrl } from '../../src/analysis/lichess.ts'

// White pawn on a7 (a8 empty, b8 a rook to take); Black pawn on h2 (h1 empty, g1 a rook to take).
const W = '1r5k/P7/8/8/8/8/8/K7 w - - 0 1'
const B = 'k7/8/8/8/8/8/7p/K5R1 b - - 0 1'

/** Plays one promotion as the board does: from, to and the picked piece; the SAN, UCI and FEN that come out. */
function promote(fen: string, from: string, to: string, piece: string) {
  const g = new Chess(fen)
  const m = g.move({ from, to, promotion: piece })
  return { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), fen: g.fen(), on: g.get(to as 'a8'), g }
}

for (const [color, fen, from, to] of [['White', W, 'a7', 'a8'], ['Black', B, 'h2', 'h1']] as const) {
  for (const p of PROMOTION_PIECES) {
    test(`${color} pawn promotes to ${p.toUpperCase()} by a push: the piece, SAN, UCI and FEN are the picked one`, () => {
      const r = promote(fen, from, to, p)
      const side = color === 'White' ? 'w' : 'b'
      assert.deepEqual(r.on, { type: p, color: side })
      assert.equal(r.uci, `${from}${to}${p}`)
      assert.match(r.san, new RegExp(`^${to}=${p.toUpperCase()}[+#]?$`))
      const placed = side === 'w' ? p.toUpperCase() : p
      assert.ok(r.fen.split(' ')[0].includes(placed))
      // A legal position, read back the same.
      assert.equal(new Chess(r.fen).fen(), r.fen)
    })
  }
}

test('promotion by a capture, both colours, every piece', () => {
  for (const p of PROMOTION_PIECES) {
    const w = promote(W, 'a7', 'b8', p)
    assert.equal(w.san.replace(/[+#]$/, ''), `axb8=${p.toUpperCase()}`)
    assert.deepEqual(w.on, { type: p, color: 'w' })
    const b = promote(B, 'h2', 'g1', p)
    assert.equal(b.san.replace(/[+#]$/, ''), `hxg1=${p.toUpperCase()}`)
    assert.deepEqual(b.on, { type: p, color: 'b' })
  }
})

test('the board asks for a piece only for a legal promotion', () => {
  const w = new Chess(W)
  assert.equal(needsPromotion(w, 'a7', 'a8'), true) // push
  assert.equal(needsPromotion(w, 'a7', 'b8'), true) // capture
  assert.equal(needsPromotion(w, 'a7', 'a6'), false) // not a pawn move
  assert.equal(needsPromotion(w, 'a1', 'a2'), false) // a king, not a pawn
  assert.equal(needsPromotion(new Chess(B), 'h2', 'h1'), true)
  assert.equal(needsPromotion(new Chess(B), 'h2', 'g1'), true)
  // Blocked: no promotion, so no chooser.
  assert.equal(needsPromotion(new Chess('n6k/P7/8/8/8/8/8/K7 w - - 0 1'), 'a7', 'a8'), false)
  // Pinned: the pawn may not move at all.
  assert.equal(needsPromotion(new Chess('7k/KP5r/8/8/8/8/8/8 w - - 0 1'), 'b7', 'b8'), false)
  // No promotion piece given: chess.js refuses the move rather than picking a queen.
  assert.throws(() => new Chess(W).move({ from: 'a7', to: 'a8' }))
})

test('the chooser sits on the promotion square, toward the middle, in either orientation', () => {
  // White promoting on a8, White at the bottom: column a, from the top down.
  assert.deepEqual(pickerCells('a8', 'white'), [0, 1, 2, 3].map((row) => ({ col: 0, row })))
  // The same with Black at the bottom: a8 is the bottom-right square, the cells go up.
  assert.deepEqual(pickerCells('a8', 'black'), [7, 6, 5, 4].map((row) => ({ col: 7, row })))
  // Black promoting on h1, White at the bottom: bottom-right, going up.
  assert.deepEqual(pickerCells('h1', 'white'), [7, 6, 5, 4].map((row) => ({ col: 7, row })))
  // Black promoting on h1 with Black at the bottom (as automatic orientation shows it): top-left, going down.
  assert.deepEqual(pickerCells('h1', 'black'), [0, 1, 2, 3].map((row) => ({ col: 0, row })))
})

test('undo and redo: the line keeps the picked piece, stepping back and forth', () => {
  // The analysis board keeps a line of SAN and shows its first `ply` moves.
  const line = [promote(W, 'a7', 'a8', 'n').san, 'Kg7']
  const at = (ply: number) => {
    const g = new Chess(W)
    for (const m of line.slice(0, ply)) g.move(m)
    return g
  }
  assert.equal(at(0).get('a7')?.type, 'p')
  assert.deepEqual(at(1).get('a8'), { type: 'n', color: 'w' })
  assert.deepEqual(at(2).get('a8'), { type: 'n', color: 'w' })
  assert.equal(at(1).get('a7'), undefined)
})

test('the puzzle trainer: no piece, no move; the wrong piece is a wrong move; the book\'s piece is right', () => {
  const a = startAttempt('8/5P1k/8/8/8/8/8/6K1 w - - 0 1', ['f8=N+'])
  assert.equal(tryMove(a, 'f7', 'f8').kind, 'illegal')
  const q = tryMove(a, 'f7', 'f8', 'q')
  assert.equal(q.kind === 'wrong' && q.san, 'f8=Q')
  const n = tryMove(a, 'f7', 'f8', 'n')
  assert.equal(n.kind === 'correct' && n.san, 'f8=N+')
})

test('PGN and Lichess keep the picked piece', () => {
  for (const p of PROMOTION_PIECES) {
    const r = promote(W, 'a7', 'a8', p)
    const { pgn } = buildPgn({ startFen: W, moves: [r.san], result: '*' })
    assert.ok(pgn.includes(r.san), pgn)
    const back = new Chess()
    back.loadPgn(pgn)
    assert.deepEqual(back.get('a8'), { type: p, color: 'w' })
    assert.ok(lichessAnalysisUrl(r.fen).includes(`/${p.toUpperCase()}`), lichessAnalysisUrl(r.fen))
  }
})
