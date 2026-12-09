// Puzzle solutions matched to numbered diagrams (src/puzzles/solutions.ts).   npm run test:unit
// The texts are written after the two puzzle books the reader was built on (their own pages are copyrighted and stay
// out of the repo; tests/e2e/puzzle_book_ui.py runs on the real PDFs):
//   The Woodpecker Method: "1. Carl Hamppe – Wilhelm Steinitz, Vienna 1860 30...¦xh2†! 31.¢xh2 ¦h8 mate", the main
//   line in bold and notes in plain text, pieces in a chess font (¢ £ ¤ ¥ ¦).
//   Polgár, 5334 Problems: "1093 1.Qh5 [threatening QXf7m] 1...Nf6 ( 1...g6 2.QXe5+ ) 2.QXf7m", captures as X, mate as m.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findSolutions, type NumberedPuzzle } from '../../src/puzzles/solutions.ts'

/** A book's text from pieces, each in bold or not. */
function book(...parts: [string, boolean?][]) {
  let text = ''
  const bold: number[] = []
  for (const [t, b] of parts) {
    text += t
    for (let i = 0; i < t.length; i++) bold.push(b ? 1 : 0)
  }
  return { text, bold }
}

// White to move: 1.Qh5 Nf6 2.Qxf7#.
const SCHOLAR = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR'
// Black to move: 30...Rxh2+ 31.Kxh2 Rh8+.
const ROOKS = 'r7/1k6/8/8/7r/8/5PPP/7K'

const puzzle = (id: string, num: string, placement: string, side: 'w' | 'b', at = 0): NumberedPuzzle => ({ id, num, placement, side, at })

test('Polgár: numbered entries, brackets skipped, X and m read', () => {
  const { text, bold } = book(['Chapter 8 Solutions\n1093 1.Qh5 [threatening QXf7m] 1...Nf6 ( 1...g6 2.QXe5+ ) 2.QXf7m 1094 1...RXh2+ 2.KXh2 Ra8h8+ 1095 1.e4'])
  const s = findSolutions(text, bold, [puzzle('a', '1093', SCHOLAR, 'w'), puzzle('b', '1094', ROOKS, 'b')])
  assert.deepEqual(s.get('a')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
  assert.equal(s.get('a')?.startFen.split(' ')[1], 'w')
  assert.deepEqual(s.get('b')?.sans, ['Rxh2+', 'Kxh2', 'Rh8+'])
  assert.match(s.get('b')!.startFen, / b - - 0 1$/)
})

test('Woodpecker: bold main line, plain notes and prose skipped, source kept, move number kept', () => {
  const { text, bold } = book(
    ['1. Carl Hamppe – Wilhelm Steinitz, Vienna 1860 30...¦xh2†! 31.¢xh2 ', true],
    ['31.¢f1 ¦h1 mate is no better. ', false],
    ['¦h8† mate ', true],
    ['Black would have been lost without this resource.\n', false],
  )
  const s = findSolutions(text, bold, [puzzle('p1', '1', ROOKS, 'w')]) // the diagram's side as (mis)read: the solution says Black
  const got = s.get('p1')
  assert.deepEqual(got?.sans, ['Rxh2+', 'Kxh2', 'Rh8+'])
  assert.equal(got?.startFen, `${ROOKS} b - - 0 30`)
  assert.equal(got?.source, 'Carl Hamppe – Wilhelm Steinitz, Vienna 1860')
  assert.match(got!.text, /^30\.\.\.Rxh2\+! 31\.Kxh2 31\.Kf1/)
})

test('a hint in the heading is not kept as the source', () => {
  const { text, bold } = book(['3. Wilhelm Steinitz – Serafino Dubois, London (6) 1862 The bishop on d6 is pinned and Steinitz took advantage of that with 1.Qh5 Nf6 2.Qxf7#'])
  const s = findSolutions(text, bold, [puzzle('p3', '3', SCHOLAR, 'w')])
  assert.equal(s.get('p3')?.source, 'Wilhelm Steinitz – Serafino Dubois, London (6) 1862')
  assert.deepEqual(s.get('p3')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
})

test('a number in a caption is not the entry: the heading that starts the line is (Woodpecker p.33/224)', () => {
  // The exercise page's last captions run straight into the solutions page: "London (1) 1864" and the year "1867" are
  // within reach of the first solution's moves, but "1. Carl Hamppe ..." is its entry.
  const { text, bold } = book([
    '1 \n2 \nHamppe – Steinitz, Vienna 1860 \nGreen – Steinitz, London (1) 1864 \nFraser – Steinitz, Dundee 1867 \nSteinitz – Solutions page 224\n\n' +
      '1. Carl Hamppe – Wilhelm Steinitz, Vienna 1860 30...¦xh2†! 31.¢xh2 ¦h8† mate\n',
    true,
  ])
  const s = findSolutions(text, bold, [puzzle('p1', '1', ROOKS, 'b', 2)])
  assert.equal(s.get('p1')?.source, 'Carl Hamppe – Wilhelm Steinitz, Vienna 1860')
  assert.equal(s.get('p1')?.at, text.indexOf('1. Carl'))
})

test('a number whose moves are not legal from that diagram is not its solution', () => {
  // "12" here is a count in prose; the moves after it are another position's.
  const { text, bold } = book(['After 12 moves 30...Rxh2+ 31.Kxh2 was played.'])
  assert.equal(findSolutions(text, bold, [puzzle('x', '12', SCHOLAR, 'w')]).size, 0)
})

test('an entry before its diagram is not its solution; the one after is', () => {
  const { text, bold } = book(['5 1.Qh5 Nf6 2.Bxf7+ ...diagram here... 5 1.Qh5 Nf6 2.Qxf7#'])
  const s = findSolutions(text, bold, [puzzle('p5', '5', SCHOLAR, 'w', text.indexOf('diagram'))])
  assert.deepEqual(s.get('p5')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
})

test('a printed move that is not legal is not read as a nearby legal one (Polgár 1048: 1.Rd5+ on a misread board)', () => {
  // "Qh4" is one letter from the legal Qh5; on a misread diagram such a guess gives a wrong answer, so: no solution.
  const { text, bold } = book(['1048 1.Qh4 Nf6 2.Qxf7#'])
  assert.equal(findSolutions(text, bold, [puzzle('p', '1048', SCHOLAR, 'w')]).size, 0)
})

test('in a book of heading entries, a number in running text never takes a solution (Woodpecker 11)', () => {
  // Entry 11's own moves don't fit its (misread) board; a "11" in another entry's notes does, by chance.
  const entries = Array.from({ length: 12 }, (_, i) => `${i + 20}. A Player – B Player, Town 1900 1.Qh5 Nf6 2.Qxf7#\n`).join('')
  const { text, bold } = book([`11. George Mackenzie – Wilhelm Steinitz, Vienna 1882 34.Be4!\n${entries}40. C – D, Town 1901 after 11 1.Qh5 Nf6\n`])
  const ps = [puzzle('p11', '11', SCHOLAR, 'w'), ...Array.from({ length: 12 }, (_, i) => puzzle(`q${i}`, String(i + 20), SCHOLAR, 'w'))]
  const s = findSolutions(text, bold, ps)
  assert.equal(s.size, 12)
  assert.equal(s.has('p11'), false)
})

test('a game whose opening moves are legal in the puzzle too: the solution is still the move after "(Diagram)"', () => {
  // "1.Nf3" can be played in the puzzle position, but the puzzle is the position at "(Diagram)" (Polgár 4467-4840).
  const { text, bold } = book(['4467 1.Nf3 Nf6 2.Ng1 Ng8 (Diagram) 3.Qh5 Nf6 4.Qxf7# Smith - Jones (Town - 1932) 4468 1.d4'])
  const s = findSolutions(text, bold, [puzzle('g', '4467', SCHOLAR, 'w')])
  assert.deepEqual(s.get('g')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
  assert.equal(s.get('g')?.startFen.split(' ')[5], '3')
})

test('a line stops at the first move that cannot be played', () => {
  const { text, bold } = book(['7 1.Qh5 Nf6 2.Rxe5 Kxe5'])
  assert.deepEqual(findSolutions(text, bold, [puzzle('p7', '7', SCHOLAR, 'w')]).get('p7')?.sans, ['Qh5', 'Nf6'])
})

test('a move from another move number is a variation, not the main line', () => {
  // "2.Bxf7+" is an alternative to the second move, printed after the main line's reply without brackets.
  const { text, bold } = book(['9 1.Qh5 Nf6 1.Qf3 Nf6 2.Qxf7#'])
  assert.deepEqual(findSolutions(text, bold, [puzzle('p9', '9', SCHOLAR, 'w')]).get('p9')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
})

test('a game given from its first move: the solution starts at "(Diagram)"', () => {
  const { text, bold } = book(['4938 Polgar - Kovacs, Budapest 1985 1.e4 e5 2.Bc4 Nc6 (Dia-gram) 3.Qh5 Nf6 4.Qxf7# 1-0'])
  const s = findSolutions(text, bold, [puzzle('g', '4938', SCHOLAR, 'w')])
  assert.deepEqual(s.get('g')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
  assert.match(s.get('g')!.startFen, / w .* 3$/)
})

test('books numbering each chapter from 1: each entry goes to the first diagram it fits that has no solution yet', () => {
  const { text, bold } = book(['1 1.Qh5 Nf6 2.Qxf7# ... 1 30...Rxh2+ 31.Kxh2'])
  const s = findSolutions(text, bold, [puzzle('c1', '1', SCHOLAR, 'w'), puzzle('c2', '1', ROOKS, 'b')])
  assert.deepEqual(s.get('c1')?.sans, ['Qh5', 'Nf6', 'Qxf7#'])
  assert.deepEqual(s.get('c2')?.sans, ['Rxh2+', 'Kxh2'])
})

test('an underpromotion and mate printed skak-style', () => {
  const placement = '6k1/5P2/6K1/8/8/8/8/8' // 1.f8=Q+?? is stalemate-free but 1.f8R is the book's
  const { text, bold } = book(['19 1.f8Rm'])
  // f8=R is no mate here, but it is legal: the book's move is kept as printed (the trainer checks moves, not mates).
  assert.deepEqual(findSolutions(text, bold, [puzzle('u', '19', placement, 'w')]).get('u')?.sans, ['f8=R+'])
})
