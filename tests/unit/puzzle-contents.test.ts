// A book's sections from its printed pages: its table of contents, or its running heads (src/puzzles/contents.ts).
//   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readContents, readToc, runningHeads, tidyTitle, tocEntry, type PageText } from '../../src/puzzles/contents.ts'

const para = (top: number, ...lines: string[]) => ({ top, lines })
const blank = (): PageText => [para(0.5, 'Some text of the page, nothing more.')]

test('a contents line: dot leaders, plain numbers, a lost number, roman numerals', () => {
  assert.deepEqual(tocEntry('2.2 Combinations #2 (451-3514) . . . . . . . . . . 88'), { title: '2.2 Combinations #2 (451-3514)', printed: 88 })
  assert.deepEqual(tocEntry('1 Mates 9'), { title: '1 Mates', printed: 9 })
  assert.deepEqual(tocEntry('Problems 1–48 ........ 2'), { title: 'Problems 1–48', printed: 2 })
  assert.deepEqual(tocEntry('4 600 Miniature games 762'), { title: '4 600 Miniature games', printed: 762 })
  assert.deepEqual(tocEntry('6.1 Polg´ar sisters’ combinations . . . . . . .'), { title: '6.1 Polgár sisters’ combinations' })
  assert.equal(tocEntry('About this edition . . . . . iv'), null)
  assert.equal(tocEntry('Introduction..... Error! Bookmark not defined.'), null)
  // "#2" is part of the title, not a page number.
  assert.equal(tocEntry('Combinations #2'), null)
  assert.equal(tidyTitle('Biography of L´aszl´o Polg´ar'), 'Biography of László Polgár')
})

/**
 * A book shaped like Polgár's *Chess: 5334 Problems*: no bookmarks, a printed contents on page 4 whose page numbers
 * drift from the PDF's (+2 in one place, +0 in another), running heads with the book's title before the section's
 * on one line, chapter title pages with no running head, and a contents line that lost its page number.
 */
function polgar(): PageText[] {
  const pages: PageText[] = Array.from({ length: 60 }, blank)
  pages[3] = [
    para(0.19, 'Contents'),
    para(0.28, '1 Mates 9'),
    para(0.31, '1.1 Mate in 1 . . . . . . . . . . 9'),
    para(0.35, '2 Mate in Two 20'),
    para(0.38, '2.1 White to Move #2 . . . . . . . 20'),
    para(0.41, '2.2 Combinations #2 (451-3514) . . . . . . . 26'),
    para(0.55, '4 600 Miniature games 38'),
    para(0.58, '4.1 f3 (f6) combinations (4463-4562) . . . . . 39'),
    para(0.8, '5 Simple endgames 48'),
    para(0.83, '5.1 White draws (5063-5104) . . . . . . . 48'),
    para(0.9, ' Polg´ar sisters’ tournament-games combinations (5207-5334)'),
    para(0.93, '6.1 Polg´ar sisters’ combinations . . . . . . . . .'),
  ]
  const head = (p: number, s: string) => (pages[p - 1] = [para(0.047, `5334 Problems, Combinations & Games ${s}`), para(0.084, String(p * 6)), para(0.12, '8')])
  const chapter = (p: number, n: number, s: string) => (pages[p - 1] = [para(0.135, `Chapter ${n}`), para(0.214, s)])
  for (let p = 11; p <= 21; p++) head(p, '1.1 Mate in 1')
  chapter(22, 2, 'Mate in Two')
  for (let p = 23; p <= 29; p++) head(p, '2.1 White to Move #2')
  for (let p = 30; p <= 39; p++) head(p, '2.2 Combinations #2 (451-3514)') // later than its printed 26 + 2
  chapter(40, 4, '600 Miniature games')
  for (let p = 41; p <= 47; p++) head(p, '4.1 f3 (f6) combinations (4463-4562)')
  chapter(48, 5, 'Simple endgames') // printed 48: no offset here
  for (let p = 49; p <= 53; p++) head(p, '5.1 White draws (5063-5104)')
  for (let p = 54; p <= 58; p++) head(p, '6.1 Polg´ar sisters’ combinations')
  return pages
}

test('the printed contents of a book without bookmarks, each section placed where the book prints it', () => {
  const pages = polgar()
  const toc = readToc(pages)
  assert.deepEqual(toc.pages, [4])
  // (The chapter 6 line lost its page number and has no leaders: not read as an entry. Its section 6.1 is.)
  assert.equal(toc.entries.length, 10)
  assert.deepEqual(readContents(pages), [
    { page: 11, title: '1 Mates' },
    { page: 11, title: '1.1 Mate in 1' },
    { page: 22, title: '2 Mate in Two' },
    { page: 23, title: '2.1 White to Move #2' },
    { page: 30, title: '2.2 Combinations #2 (451-3514)' },
    { page: 40, title: '4 600 Miniature games' },
    { page: 41, title: '4.1 f3 (f6) combinations (4463-4562)' },
    { page: 48, title: '5 Simple endgames' },
    { page: 49, title: '5.1 White draws (5063-5104)' },
    { page: 54, title: '6.1 Polgár sisters’ combinations' },
  ])
})

test('contents whose sections print no heading: placed by the offset the others agree on', () => {
  const pages: PageText[] = Array.from({ length: 40 }, blank)
  pages[2] = [para(0.1, 'Contents'), para(0.2, '1 Setup 3', '1.1 Layout . . . . . . 3', '1.2 Notation . . . . . . 4', '2 Movement 7', '2.1 Capturing . . . . 7', '2.2 Pawn . . . . 8')]
  pages[9] = [para(0.1, 'Chapter 1'), para(0.2, 'Setup'), para(0.4, 'The board is set up...')]
  pages[13] = [para(0.1, 'Chapter 2'), para(0.2, 'Movement')]
  const s = readContents(pages)
  assert.deepEqual(
    s.map((x) => [x.page, x.title]),
    [[10, '1 Setup'], [10, '1.1 Layout'], [11, '1.2 Notation'], [14, '2 Movement'], [14, '2.1 Capturing'], [15, '2.2 Pawn']],
  )
})

test('no contents: none read; a contents that matches nothing in the book: none placed', () => {
  assert.deepEqual(readContents(Array.from({ length: 30 }, blank)), [])
  const pages: PageText[] = Array.from({ length: 30 }, blank)
  pages[1] = [para(0.1, 'Contents'), para(0.2, 'Alpha 3', 'Beta 9', 'Gamma 14')]
  assert.equal(readToc(pages).entries.length, 3)
  assert.deepEqual(readContents(pages), [])
  // A page of a game's moves is not a contents.
  const game: PageText[] = Array.from({ length: 30 }, blank)
  game[2] = [para(0.1, 'Nf3 Nf6 12', 'Bc4 e6 11', 'Qe2 Be7 10', 'Rd1 O-O 9', 'h3 b6 8', 'g4 Bb7 7')]
  assert.deepEqual(readToc(game).entries, [])
})

test('running heads: the book title set before the section on one line is left out', () => {
  const heads = runningHeads(polgar())
  assert.equal(heads.get(12), '1.1 Mate in 1')
  assert.equal(heads.get(35), '2.2 Combinations #2 (451-3514)')
  assert.equal(heads.get(55), '6.1 Polgár sisters’ combinations')
  assert.equal(heads.has(22), false) // a chapter's title page has none
})

test('running heads: the book title on every left-hand page and the page numbers are left out', () => {
  const pages: PageText[] = Array.from({ length: 40 }, blank)
  for (let p = 1; p <= 40; p++) {
    const own = p <= 20 ? 'Easy Exercises' : 'Intermediate Exercises'
    pages[p - 1] = [para(0.03, p % 2 ? `${own} ${p}` : `${p} The Woodpecker Method`), para(0.2, 'text')]
  }
  const heads = runningHeads(pages)
  assert.equal(heads.get(5), 'Easy Exercises')
  assert.equal(heads.get(31), 'Intermediate Exercises')
  assert.equal(heads.has(6), false)
})
