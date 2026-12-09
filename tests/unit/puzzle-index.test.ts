// The puzzle index: puzzles grouped by the book's chapters, and the search (src/puzzles/book.ts).   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupPuzzles, matchesQuery, type Puzzle } from '../../src/puzzles/book.ts'

let n = 0
function puzzle(page: number, num?: string, section?: string): Puzzle {
  const id = `d${n++}`
  return {
    id,
    diagram: { id, page, placement: '8/8/8/8/8/8/8/8', rect: { x: 0, y: 0, w: 0.3, h: 0.3 } } as unknown as Puzzle['diagram'],
    page,
    index: 1,
    num,
    section,
    solution: null,
  }
}

test('puzzles are grouped by chapter, across pages, each in book order (The Woodpecker Method)', () => {
  const ps = [
    puzzle(32, '1', '1. Easy Exercises'),
    puzzle(32, '2', '1. Easy Exercises'),
    puzzle(50, '105', '1. Easy Exercises'),
    puzzle(70, '223', '2. Intermediate Exercises'),
    puzzle(198, '985', '3. Advanced Exercises'),
  ]
  const gs = groupPuzzles(ps)
  assert.deepEqual(gs.map((g) => g.title), ['1. Easy Exercises', '2. Intermediate Exercises', '3. Advanced Exercises'])
  assert.deepEqual(gs[0].puzzles.map((p) => p.num), ['1', '2', '105'])
  assert.deepEqual([gs[0].first, gs[0].last], [32, 50])
})

test('a book with no sections falls back to pages, and no puzzle is dropped', () => {
  const ps = [puzzle(5, '1'), puzzle(5, '2'), puzzle(6), puzzle(7, '4')]
  const gs = groupPuzzles(ps)
  assert.deepEqual(gs.map((g) => g.title), ['Page 5', 'Page 6', 'Page 7'])
  assert.equal(gs.flatMap((g) => g.puzzles).length, ps.length)
})

test('puzzles before the first section are kept together; a section that comes back stays one group', () => {
  const ps = [puzzle(3), puzzle(10, '1', 'Chapter 1'), puzzle(11, '2', 'Chapter 2'), puzzle(12, '3', 'Chapter 1')]
  const gs = groupPuzzles(ps)
  assert.deepEqual(gs.map((g) => [g.title, g.puzzles.length]), [['Other puzzles', 1], ['Chapter 1', 2], ['Chapter 2', 1]])
})

test('search: by printed number, page or chapter name', () => {
  const p = puzzle(50, '105', '1. Easy Exercises')
  for (const q of ['105', 'No. 105', 'no 105', '#105', '50', 'p. 50', 'page 50', 'p50', 'Easy Exercises', 'easy', '  1. easy  ', '']) {
    assert.ok(matchesQuery(p, q), q)
  }
  for (const q of ['106', 'No. 50', 'page 105', 'Intermediate', '#10']) assert.ok(!matchesQuery(p, q), q)
  // A puzzle without a number or section is still found by its page.
  assert.ok(matchesQuery(puzzle(7), 'p 7'))
  assert.ok(!matchesQuery(puzzle(7), 'easy'))
})
