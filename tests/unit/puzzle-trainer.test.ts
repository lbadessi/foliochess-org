// Solving a puzzle move by move (src/puzzles/trainer.ts).   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hint, numberedLine, playReply, positionAt, retry, reveal, solverSide, startAttempt, tryMove, turnOf, unplayable } from '../../src/puzzles/trainer.ts'

// White to move: 1.Qh5 Nf6 2.Qxf7#.
const SCHOLAR = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 1'
// Black to move, one move: 30...Rxh2+.
const ROOKS = 'r7/1k6/8/8/7r/8/5PPP/7K b - - 0 30'

test('a single-move puzzle: the right move completes it', () => {
  const a = startAttempt(ROOKS, ['Rxh2+'])
  assert.equal(solverSide(a), 'b')
  assert.equal(turnOf(a), 'solver')
  const r = tryMove(a, 'h4', 'h2')
  assert.equal(r.kind, 'correct')
  if (r.kind !== 'correct') return
  assert.equal(r.san, 'Rxh2+')
  assert.equal(r.turn, 'done')
})

test('a multi-move puzzle: solver, book reply, solver', () => {
  let a = startAttempt(SCHOLAR, ['Qh5', 'Nf6', 'Qxf7#'])
  const r1 = tryMove(a, 'd1', 'h5')
  assert.equal(r1.kind === 'correct' && r1.turn, 'reply')
  a = (r1 as { attempt: typeof a }).attempt
  // While the reply is due, the board takes no move from the solver (nor for the other side).
  assert.equal(tryMove(a, 'g8', 'f6').kind, 'locked')
  a = playReply(a)
  assert.equal(turnOf(a), 'solver')
  assert.equal(positionAt(a).turn(), 'w')
  const r2 = tryMove(a, 'h5', 'f7')
  assert.equal(r2.kind === 'correct' && r2.turn, 'done')
  assert.equal(tryMove((r2 as { attempt: typeof a }).attempt, 'a2', 'a3').kind, 'locked')
})

test('a wrong move is counted and the board stays; then the right one still solves it', () => {
  let a = startAttempt(SCHOLAR, ['Qh5', 'Nf6', 'Qxf7#'])
  const w = tryMove(a, 'd1', 'f3')
  assert.equal(w.kind, 'wrong')
  a = (w as { attempt: typeof a }).attempt
  assert.equal(a.mistakes, 1)
  assert.equal(a.ply, 0)
  assert.equal(tryMove(a, 'd1', 'd5').kind, 'illegal') // not a legal move: not a mistake
  const r = tryMove(a, 'd1', 'h5')
  assert.equal(r.kind, 'correct')
  assert.equal((r as { attempt: typeof a }).attempt.mistakes, 1)
})

test('another mate than the book gives ends the line too', () => {
  const two = '6k1/5ppp/8/8/8/8/8/R3R1K1 w - - 0 1' // Ra8# (the book's) and Re8# both mate
  const r = tryMove(startAttempt(two, ['Ra8#']), 'e1', 'e8')
  assert.equal(r.kind, 'correct')
  if (r.kind !== 'correct') return
  assert.equal(r.mate, true)
  assert.equal(r.turn, 'done')
  assert.deepEqual(r.attempt.line, ['Re8#'])
})

test('hint names the piece and its square, not where it goes', () => {
  const a = startAttempt(SCHOLAR, ['Qh5', 'Nf6', 'Qxf7#'])
  const h = hint(a)!
  assert.deepEqual([h.square, h.piece, h.attempt.hints], ['d1', 'queen', 1])
})

test('an underpromotion the book gives is right only when the solver picks that piece', () => {
  const a = startAttempt('8/5P1k/8/8/8/8/8/6K1 w - - 0 1', ['f8=N+'])
  assert.equal(tryMove(a, 'f7', 'f8', 'q').kind, 'wrong')
  const r = tryMove(a, 'f7', 'f8', 'n')
  assert.equal(r.kind === 'correct' && r.san, 'f8=N+')
})

test('reveal and retry keep what the attempt cost', () => {
  let a = startAttempt(SCHOLAR, ['Qh5', 'Nf6', 'Qxf7#'])
  a = (tryMove(a, 'd1', 'h5') as { attempt: typeof a }).attempt
  a = reveal(playReply(a))
  a = retry(a)
  assert.equal(a.ply, 0)
  assert.equal(a.revealed, true)
})

test('the line is numbered from the puzzle\'s move number', () => {
  assert.deepEqual(numberedLine(ROOKS, ['Rxh2+', 'Kxh2', 'Rh8+']).map((m) => m.label + m.san), ['30…Rxh2+', '31.Kxh2', 'Rh8+'])
})

test('a board the scan misread as no legal position is reported, not thrown (Polgár page 3: two black kings)', () => {
  assert.equal(unplayable('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), null)
  assert.match(unplayable('k3k3/8/8/8/8/8/8/4K3 w - - 0 1') ?? '', /too many black kings/)
  assert.match(unplayable('4k3/8/8/8/8/8/8/4K2P w - - 0 1') ?? '', /pawns/)
})
