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

test('on: the side to move is at the bottom, whatever the orientation otherwise', () => {
  for (const otherwise of ['white', 'black'] as const) {
    assert.equal(orientationFor(true, 'w', otherwise), 'white')
    assert.equal(orientationFor(true, 'b', otherwise), 'black')
  }
})

test('on: through a game the board alternates with the active colour, and the position is untouched', () => {
  const g = new Chess()
  const seen: string[] = []
  for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']) {
    const fen = g.fen()
    seen.push(orientationFor(true, g.turn(), 'white'))
    assert.equal(g.fen(), fen)
    g.move(san)
  }
  seen.push(orientationFor(true, g.turn(), 'white'))
  assert.deepEqual(seen, ['white', 'black', 'white', 'black', 'white', 'black'])
})

test('a position with Black to move (as read from the diagram) opens from Black', () => {
  const g = new Chess('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1')
  assert.equal(orientationFor(true, g.turn(), 'white'), 'black')
})

test('the switch changes the choice (no storage in node: kept for the visit)', () => {
  setAutoFlip(true)
  assert.equal(isAutoFlip(), true)
  setAutoFlip(false)
  assert.equal(isAutoFlip(), false)
})
