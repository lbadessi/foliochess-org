// A book's game as PGN, for Lichess.   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { buildPgn } from '../../src/chess/pgn.ts'

const START = new Chess().fen()
const RUY = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6']

/** The main line chess.js reads back from a PGN, and the position it starts from. */
const readBack = (pgn: string) => {
  const g = new Chess()
  g.loadPgn(pgn)
  const sans = g.history()
  while (g.undo());
  return { sans, fen: g.fen() }
}

test('a standard game: the seven tags, numbers and result', () => {
  const { pgn, moves } = buildPgn({ startFen: START, moves: RUY, result: '1-0' })
  assert.equal(moves, 8)
  assert.equal(
    pgn,
    [
      '[Event "?"]', '[Site "?"]', '[Date "????.??.??"]', '[Round "?"]', '[White "?"]', '[Black "?"]', '[Result "1-0"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 1-0',
      '',
    ].join('\n'),
  )
  assert.deepEqual(readBack(pgn).sans, RUY)
})

test('incomplete metadata: unknown tags stay "?", the result "*"; known ones are written and escaped', () => {
  const { pgn } = buildPgn({ startFen: START, moves: RUY, tags: { White: 'Larsen', Black: undefined, Annotator: 'He said "hi"' } })
  assert.match(pgn, /\[White "Larsen"\]/)
  assert.match(pgn, /\[Black "\?"\]/)
  assert.match(pgn, /\[Result "\*"\]/)
  assert.match(pgn, /\[Annotator "He said 'hi'"\]/)
  assert.deepEqual(readBack(pgn).sans, RUY)
  assert.match(pgn, /Nf6 \*\n$/)
  assert.doesNotMatch(pgn, /FEN|SetUp/)
  // An unknown result string isn't passed on.
  assert.match(buildPgn({ startFen: START, moves: RUY, result: '1–0?' }).pgn, /Nf6 \*\n$/)
})

test('a game from a diagram: SetUp and FEN, numbers from the position, Black to move first', () => {
  const fen = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R2QKB1R b KQ - 0 9'
  const { pgn } = buildPgn({ startFen: fen, moves: ['dxc4', 'Bxc4', 'a6'] })
  assert.match(pgn, /\[SetUp "1"\]\n\[FEN "r1bq1rk1\/pp2bppp\/2n1pn2\/3p4\/2PP4\/2N2N2\/PP2BPPP\/R2QKB1R b KQ - 0 9"\]/)
  assert.match(pgn, /\n\n9\.\.\. dxc4 10\. Bxc4 a6 \*\n$/)
  const back = readBack(pgn)
  assert.deepEqual(back.sans, ['dxc4', 'Bxc4', 'a6'])
  assert.equal(back.fen, fen)
})

test('notes become variations after the move they replace, nested where a note branches off a note', () => {
  const { pgn, variations, dropped } = buildPgn({
    startFen: START,
    moves: RUY,
    variations: [
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], // 3. Bc4 instead of 3. Bb5
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], // and 3...Nf6 instead of 3...Bc5, inside it
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'], // 3...Nf6, the Berlin
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'], // only the main line again: nothing new
      ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Kf7'], // not legal: left out
    ],
  })
  assert.equal(variations, 3)
  assert.equal(dropped, 1)
  assert.match(pgn.replace(/\n(?=.)/g, ' ').replace(/\] \[/g, ']\n['), /1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 \(3\. Bc4 Bc5 \(3\.\.\. Nf6\)\) 3\.\.\. a6 \(3\.\.\. Nf6\) 4\. Ba4 Nf6 \*/)
  // chess.js reads the main line back past the variations.
  assert.deepEqual(readBack(pgn).sans, RUY)
})

test('annotations: a comment before the moves', () => {
  const { pgn } = buildPgn({ startFen: START, moves: ['d4', 'd5'], comment: 'From the book {p. 12}' })
  assert.match(pgn, /\n\n\{ From the book p\. 12 \} 1\. d4 d5 \*\n$/)
  assert.deepEqual(readBack(pgn).sans, ['d4', 'd5'])
})

test('a long game: every move, lines of at most 80 characters', () => {
  // Knights out and back, 60 moves (it stops short of a fivefold repetition, which ends a game).
  const sans: string[] = []
  for (let k = 0; k < 15; k++) sans.push('Nf3', 'Nf6', 'Ng1', 'Ng8')
  const g = new Chess()
  const moves = sans.filter((s) => !g.isGameOver() && (g.move(s), true))
  const { pgn, moves: n } = buildPgn({ startFen: START, moves })
  assert.equal(n, moves.length)
  assert.ok(pgn.split('\n').every((l) => l.length <= 80))
  assert.deepEqual(readBack(pgn).sans, moves)
})

test('a main line with an illegal move is not exported', () => {
  assert.throws(() => buildPgn({ startFen: START, moves: ['e4', 'e5', 'Ke3'] }))
})
