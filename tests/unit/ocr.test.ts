// Reading a scan's OCR'd notation (src/chess/ocr.ts). The words are as Acrobat's OCR gives them in Larsen's Best Games
// (Quality Chess figurines, scanned and ClearScanned).   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { piecesFor, playReadings, readWord, repairOcrNotation } from '../../src/chess/ocr.ts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const sans = (word: string, where: 'prose' | 'numbered' | 'notation' = 'notation') => readWord(word, where)?.map((r) => r.san) ?? null
/** What a word plays in `fen`: the SAN, or the failure reason. */
const play = (fen: string, word: string) => {
  const rs = readWord(word, 'notation')
  if (!rs) return 'unread'
  const r = playReadings(new Chess(fen), rs, { explain: false })
  return r.ok ? r.san : r.reason
}

test('each figurine as the OCR misreads it', () => {
  for (const g of ['tlJ', 'tt:J', 'ttJ', 't2J', 'tl:J', 'l2J', 'ltJ', 'lt:J', 'lLJ', 'tLl', 'llJ', 'tb', '<1J', 'CfJ', 'll:J']) assert.deepEqual(piecesFor(g), ['N'], g)
  for (const g of ["'if", "'iV", "'iY", "'ii'", 'fl', "'i:V", "'i¥", "Vi'", "'S'", '°i', "'ti'"]) assert.deepEqual(piecesFor(g), ['Q'], g)
  for (const g of ['l:t', 'l::t', 'l::[', 'l:I', 'J::f.', 'J;:f.', 'l::f.', 'ld.', 'Il', 'll', 'l:r.', ':', 'n']) assert.deepEqual(piecesFor(g), ['R'], g)
  for (const g of ['.i', 'i.', '.i.', '..t', '.t', 'iL', 'i!.', 'i,']) assert.deepEqual(piecesFor(g), ['B'], g)
  for (const g of ['@', 'w', '<it>', "'lt>", "'lt"]) assert.deepEqual(piecesFor(g), ['K'], g)
  // A glyph the OCR couldn't name is a bishop first, a rook next (as measured on the book); "W" a king, then a queen.
  assert.deepEqual(piecesFor('�')!.slice(0, 2), ['B', 'R'])
  assert.deepEqual(piecesFor('W'), ['K', 'Q'])
  // Prose is no figurine.
  for (const g of ['the', 'Karpov', 'and']) assert.equal(piecesFor(g), null, g)
})

test('words of notation and their readings', () => {
  assert.deepEqual(sans('tlJc3'), ['Nc3'])
  assert.deepEqual(sans("'ifxd5"), ['Qxd5', 'Qfxd5'])
  assert.ok(sans('l:tfe1')!.includes('Rfe1'))
  // An S is a 5 or an 8, as likely either way.
  assert.ok(sans('l::f.fbS')!.includes('Rfb5') && sans('l::f.fbS')!.includes('Rfb8'))
  // (In the game's notation, after the pawn's readings come those of a figurine the OCR lost: "dS" for ♕d5.)
  assert.deepEqual(sans('dS')!.slice(0, 2), ['d5', 'd8'])
  assert.deepEqual(sans('exdS', 'numbered'), ['exd5', 'exd8'])
  // "as" is English in prose, a5 in the game's notation.
  assert.equal(sans('as', 'prose'), null)
  assert.deepEqual(sans('as', 'notation')!.slice(0, 2), ['a5', 'a8'])
  // A figurine lost altogether ("xf3"): any piece to the square, only in notation.
  assert.ok(sans('xf3')!.includes('Nxf3'))
  assert.equal(sans('xf3', 'prose'), null)
  // Notation as printed needs no reading outside the game's notation.
  assert.equal(sans('Nf3', 'prose'), null)
  assert.equal(sans('e4', 'prose'), null)
})

// Karpov-Larsen, Montreal 1979 (page 17), as the book gives it.
const GAME = 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Bd2 Bg4 Be2 Bxe2 Ncxe2 Qb6 Nf3 Nbd7 O-O e6 c4 Be7 b4 O-O a4 c6 Qc2 Qc7 Rfe1 b6 a5 Rfb8 a6'.split(' ')
/** The game's position after `plies` plies. */
const after = (plies: number) => {
  const g = new Chess()
  for (const s of GAME.slice(0, plies)) g.move(s)
  return g.fen()
}

test('the position picks the reading', () => {
  // The scan's words for Karpov-Larsen, each read in its own position, give the book's moves.
  const scan = ['e4', 'dS', 'exdS', "'ifxd5", 'tlJc3', "'ifas", 'd4', 'tlJf6', '�d2', 'i!.g4', '�e2', 'iLxe2', 't2Jcxe2', "'ii'b6",
    'tlJf3', 'tlJbd7', '0-0', 'e6', 'c4', '�e7', 'b4', '0-0', 'a4', 'c6', "'ifc2", 'flc7', 'l:tfe1', 'b6', 'aS', 'l::f.fbS', 'a6']
  assert.equal(scan.length, GAME.length)
  scan.forEach((w, k) => {
    const rs = readWord(w, 'notation')
    const r = rs ? playReadings(new Chess(after(k)), rs) : null
    // (Notation as printed has no readings: it is played as it is.)
    const got = r ? (r.ok ? r.san : r.reason) : new Chess(after(k)).move(w.replace(/0/g, 'O')).san
    assert.equal(got, GAME[k], `ply ${k + 1}: "${w}"`)
  })
  // An S that can only be an 8 (15...Rfb8: no rook reaches b5), and one that can only be a 5 (1...d5).
  assert.equal(play(after(29), 'l::f.fbS'), 'Rfb8')
  assert.equal(play(after(1), 'dS'), 'd5')
  // Two knights reach d7: the origin file in the word picks one (8...Nbd7).
  assert.equal(play(after(15), 'tlJbd7'), 'Nbd7')
  // A figurine read as a bishop that can only be a king (no bishop reaches g7).
  assert.equal(play('6k1/5p2/8/8/8/8/8/6K1 b - - 0 1', '�g7'), 'Kg7')
  // Two different moves legal at the same cost (an S as a5 or a8): ambiguous, and nothing is played.
  const chess = new Chess('7k/8/8/8/8/8/R7/4K3 w - - 0 1')
  const r = playReadings(chess, readWord('l:taS', 'notation')!)
  assert.equal(r.ok ? r.san : r.reason, 'ambiguous')
  assert.equal(chess.fen(), '7k/8/8/8/8/8/R7/4K3 w - - 0 1')
  // A word no legal move fits stays unplayed (no knight reaches e5 at the start).
  assert.equal(play(START, 'tlJe5'), 'illegal')
})

test('a repaired text keeps its length, numbers and all', () => {
  const raw = "Montreal 1 9 79 1 .e4 dS!? 2.exdS 'ifxd5 3.tlJc3 'if as 4.d4 tlJf6 5.�d2 1 0.c4 �e7 1 1 .b4 0-0 1 3.'ifc2 flc7 1 4.l:tfe1 b6 1 5.aS l::f.fbS!? 2 2 . . . tbxe 7 S.c4 o-o"
  const r = repairOcrNotation(raw, () => true)
  assert.equal(r.text.length, raw.length)
  // The years are left alone; move numbers are joined, their spaces moved after the dots.
  assert.match(r.text, /Montreal 1 9 79 1\. e4 d5!\? 2\.exd5 /)
  assert.match(r.text, /10\.\s+c4/)
  assert.match(r.text, /11\.\s+b4/)
  assert.match(r.text, /22\.\.\.  /)
  assert.match(r.text, /Nxe7/)
  // An S on its own before a move is a move number; o-o is castling.
  assert.match(r.text, /5\.c4 0-0$/)
  // Each repaired move keeps its readings (the position picks one), and the printed word it came from.
  const read = [...r.readings].map(([end, rs]) => ({ printed: raw.slice(r.starts.get(end - rs[0].san.length), end), sans: rs.map((x) => x.san) }))
  const of = (w: string) => read.find((x) => x.printed === w)?.sans ?? []
  for (const [w, san] of [["'ifxd5", 'Qxd5'], ['tlJc3', 'Nc3'], ["'if as", 'Qa5'], ['tlJf6', 'Nf6'], ['�d2', 'Bd2'], ['�e7', 'Be7'], ["'ifc2", 'Qc2'], ['flc7', 'Qc7'], ['l:tfe1', 'Rfe1'], ['l::f.fbS', 'Rfb8']])
    assert.ok(of(w).includes(san), `${w}: ${of(w)}`)
  assert.ok(of('l::f.fbS').includes('Rfb5'))
  // "tbxe 7": the square joined again.
  assert.ok(read.some((x) => x.sans.includes('Nxe7')))
})

test('a square split by a space, told from the next move number by the numbers before it', () => {
  const read = (s: string) => repairOcrNotation(s, () => true).text.replace(/\s+/g, ' ')
  // After move 11, "1 2." is move 12: the "a" is an 8 of ♖b8, not a square a1.
  assert.equal(read('1 1 ... �ba 1 2.h3'), '11... Bb8 12. h3')
  // After move 2, "6 3." is g6 then 3.
  assert.equal(read('1 .d4 t2Jf6 2.c4 g 6 3.l2Jc3'), '1. d4 Nf6 2.c4 g6 3. Nc3')
  // After a capture, always one square.
  assert.equal(read('2 2 . . . tbxe 7 S.c4'), '22... Nxe7 5.c4')
})
