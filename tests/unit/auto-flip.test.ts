// Automatic board orientation (src/chess/autoFlip.ts).   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { isAutoFlip, orientationFor, setAutoFlip } from '../../src/chess/autoFlip.ts'

test('off by default', () => {
  assert.equal(isAutoFlip(), false)
})

test('off: the board keeps the orientation it would have, whoever is to move', () => {
  for (const turn of ['w', 'b'] as const) {
    assert.equal(orientationFor(false, turn, 'white'), 'white')
    assert.equal(orientationFor(false, turn, 'black'), 'black')
  }
})

test('off: a hand flip is already in the orientation it would have', () => {
  assert.equal(orientationFor(false, 'b', 'white', true), 'white')
})

test('on: the side to move at opening is at the bottom, whatever the orientation otherwise', () => {
  for (const otherwise of ['white', 'black'] as const) {
    assert.equal(orientationFor(true, 'w', otherwise), 'white')
    assert.equal(orientationFor(true, 'b', otherwise), 'black')
  }
})

test('a position with Black to move (as read from the diagram) opens from Black', () => {
  const g = new Chess('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1')
  assert.equal(orientationFor(true, g.turn(), 'white'), 'black')
})

// Regression: the board used to follow game.turn() and turned round after every move.
for (const [start, want] of [
  ['r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'white'],
  ['rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'black'],
] as const) {
  test(`on: a ${want === 'black' ? 'Black' : 'White'}-to-move puzzle stays from ${want} through its moves, both ways`, () => {
    const g = new Chess(start)
    const entry = g.turn()
    const seen: string[] = []
    const fens: string[] = []
    for (let i = 0; i < 6; i++) {
      seen.push(orientationFor(true, entry, 'white'))
      fens.push(g.fen())
      const m = g.moves()[0]
      g.move(m)
    }
    assert.deepEqual(new Set(seen), new Set([want]))
    // stepping back to the start: still the same
    while (g.undo()) seen.push(orientationFor(true, entry, 'white'))
    assert.deepEqual(new Set(seen), new Set([want]))
    assert.equal(g.fen(), fens[0]) // the position itself never changes with the view
  })
}

test('on: a hand flip turns the board round for that puzzle, and holds through its moves', () => {
  assert.equal(orientationFor(true, 'b', 'white', true), 'white')
  assert.equal(orientationFor(true, 'w', 'white', true), 'black')
})

test('on: the next puzzle (a new entry side, flip reset) opens from its own side to move', () => {
  assert.equal(orientationFor(true, 'b', 'white'), 'black')
  assert.equal(orientationFor(true, 'w', 'white'), 'white')
})

test('the switch changes the choice (no storage in node: kept for the visit)', () => {
  setAutoFlip(true)
  assert.equal(isAutoFlip(), true)
  setAutoFlip(false)
  assert.equal(isAutoFlip(), false)
})
