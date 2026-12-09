// Square highlights on the boards (src/chess/highlights.ts).   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { MARK, squareMarks, targets } from '../../src/chess/highlights.ts'

// White to move: the knight on c3 can take on d5 or b5, or go to four empty squares.
const KNIGHT = '4k3/8/8/1p1p4/8/2N5/8/4K3 w - - 0 1'

const isDot = (bg: unknown) => typeof bg === 'string' && bg.includes('0 30%')
const isRing = (bg: unknown) => typeof bg === 'string' && bg.includes('transparent 0 80%')

test('a selected piece: its square tinted, a dot on each empty square it reaches, a ring on each piece it takes', () => {
  const g = new Chess(KNIGHT)
  const marks = squareMarks(g, { selected: 'c3' })
  assert.equal(marks.c3.background, MARK.selected)
  for (const sq of ['a2', 'a4', 'b1', 'd1', 'e2', 'e4']) assert.ok(isDot(marks[sq]?.background), `dot on ${sq}`)
  for (const sq of ['b5', 'd5']) assert.ok(isRing(marks[sq]?.background), `ring on ${sq}`)
  // Nothing else: not the squares it can't reach, nor the other pieces.
  assert.deepEqual(Object.keys(marks).sort(), ['a2', 'a4', 'b1', 'b5', 'c3', 'd1', 'd5', 'e2', 'e4'])
})

test('the last move: both squares in sand, deeper where a piece stands; a target on one keeps the sand under it', () => {
  const g = new Chess('4k3/8/8/8/8/8/8/4K3 w - - 0 1')
  g.move('Kd2')
  g.move('Ke7')
  const marks = squareMarks(g, { lastMove: { from: 'e8', to: 'e7' } })
  assert.equal(marks.e8.background, MARK.lastFrom)
  assert.equal(marks.e7.background, MARK.lastTo)

  // The king that just came from e1 to d2, selected: e1 is one of its targets, on the last move's sand.
  const sel = squareMarks(new Chess('4k3/8/8/8/8/8/3K4/8 w - - 0 1'), { selected: 'd2', lastMove: { from: 'e1', to: 'd2' } })
  assert.equal(sel.d2.background, MARK.selected) // the selection wins over the last move on the piece's own square
  assert.ok(isDot(sel.e1.background) && String(sel.e1.background).endsWith(MARK.lastFrom), 'dot over the sand on e1')
})

test('captures: en passant is a capture; a promotion square is listed once', () => {
  const ep = new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2')
  assert.deepEqual(targets(ep, 'e5').map((t) => [t.square, t.capture]).sort(), [['d6', true], ['e6', false]])
  const promo = new Chess('3rk3/4P3/8/8/8/8/8/4K3 w - - 0 1')
  assert.deepEqual(targets(promo, 'e7').map((t) => [t.square, t.capture]).sort(), [['d8', true]])
})

test('no targets for a piece of the side not to move, an empty square or no selection', () => {
  const g = new Chess(KNIGHT)
  assert.deepEqual(targets(g, 'd5'), [])
  assert.deepEqual(targets(g, 'h4'), [])
  assert.deepEqual(targets(g, null), [])
  // An empty square selected shows nothing at all.
  assert.deepEqual(squareMarks(g, { selected: 'h4' }), {})
})
