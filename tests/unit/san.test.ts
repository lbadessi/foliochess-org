// SAN reading against real positions.   npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { normalizeMove, resolveMove } from '../../src/chess/san.ts'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
/** The move `raw` means in `fen`: its UCI, or the failure reason. */
const uci = (fen: string, raw: string, fuzzy = false) => {
  const r = resolveMove(new Chess(fen), raw, fuzzy)
  return r.ok ? r.uci : r.reason
}

test('piece moves', () => {
  assert.equal(uci(START, 'Nf3'), 'g1f3')
  assert.equal(uci(START, 'Nc3'), 'b1c3')
  const open = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
  assert.equal(uci(open, 'Bb5'), 'f1b5')
  assert.equal(uci(open, 'Qh5'), 'd1h5')
  assert.equal(uci(open, 'Ke2'), 'e1e2')
  assert.equal(uci('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2', 'Nc6'), 'b8c6')
})

test('file, rank and square disambiguation', () => {
  // Rooks on a1 and f1: both reach d1.
  const rooks = '6k1/8/8/8/8/8/8/R4RK1 w - - 0 1'
  assert.equal(uci(rooks, 'Rad1'), 'a1d1')
  assert.equal(uci(rooks, 'Rfd1'), 'f1d1')
  assert.equal(uci(rooks, 'Rd1'), 'ambiguous')
  // Rooks on d1 and d5: rank disambiguation.
  const file = '6k1/8/8/3R4/8/8/8/3R2K1 w - - 0 1'
  assert.equal(uci(file, 'R1d3'), 'd1d3')
  assert.equal(uci(file, 'R5d3'), 'd5d3')
  // Knights on b1 and f3 both reach d2.
  const knights = '4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1'
  assert.equal(uci(knights, 'Nbd2'), 'b1d2')
  assert.equal(uci(knights, 'Nfd2'), 'f3d2')
  // Queens on b4, e4 and h4 all reach e1... b4 and h4 share a rank, so only a full square names them.
  const queens = '4k3/8/8/8/1Q2Q2Q/8/8/K7 w - - 0 1'
  assert.equal(uci(queens, 'Qh4e1'), 'h4e1')
  assert.equal(uci(queens, 'Qb4e1'), 'b4e1')
  // A disambiguation that isn't needed is still read (books often over-specify).
  assert.equal(uci(START, 'Ngf3'), 'g1f3')
  assert.equal(uci(START, 'Ng1f3'), 'g1f3')
})

test('disambiguated captures', () => {
  const rooks = '3r2k1/8/8/8/8/8/8/R4RK1 b - - 0 1'
  assert.equal(uci('3q2k1/8/8/8/8/8/8/R2r1RK1 w - - 0 1', 'Raxd1'), 'a1d1')
  assert.equal(uci('3q2k1/8/8/8/8/8/8/R2r1RK1 w - - 0 1', 'Rfxd1'), 'f1d1')
  assert.equal(uci(rooks, 'Rd1'), 'd8d1')
  // Knights on c3 and f2 both take on e4: the file or rank names one.
  assert.equal(uci('4k3/8/8/8/4p3/2N5/8/3NK3 w - - 0 1', 'Ndxe4'), 'illegal') // a knight on d1 doesn't reach e4
  assert.equal(uci('4k3/8/8/8/4p3/2N5/5N2/4K3 w - - 0 1', 'N2xe4'), 'f2e4')
  assert.equal(uci('4k3/8/8/8/4p3/2N5/5N2/4K3 w - - 0 1', 'Ncxe4'), 'c3e4')
  assert.equal(uci('4k3/8/8/8/4p3/2N5/5N2/4K3 w - - 0 1', 'Nxe4'), 'ambiguous')
})

test('pawn moves, captures, promotions, en passant', () => {
  assert.equal(uci(START, 'e4'), 'e2e4')
  assert.equal(uci(START, 'f3'), 'f2f3')
  assert.equal(uci('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2', 'exd5'), 'e4d5')
  assert.equal(uci('4k3/8/6p1/5P2/8/8/8/4K3 w - - 0 1', 'fxg6'), 'f5g6')
  const promo = '7k/P7/8/8/8/8/8/4K3 w - - 0 1'
  assert.equal(uci(promo, 'a8=Q'), 'a7a8q')
  assert.equal(uci(promo, 'a8=N'), 'a7a8n')
  assert.equal(uci(promo, 'a8Q'), 'a7a8q')
  assert.equal(uci(promo, 'a8/R'), 'a7a8r')
  assert.equal(uci(promo, 'a8(B)'), 'a7a8b')
  assert.equal(uci(promo, 'a8'), 'ambiguous') // which piece?
  assert.equal(uci('1n5k/P7/8/8/8/8/8/4K3 w - - 0 1', 'axb8=Q+'), 'a7b8q')
  const ep = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'
  assert.equal(uci(ep, 'exd6'), 'e5d6')
  assert.equal(uci(ep, 'exd6e.p.'), 'e5d6')
  assert.equal(uci('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1', 'exd6'), 'illegal') // no en passant right
})

test('castling', () => {
  const both = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1'
  assert.equal(uci(both, 'O-O'), 'e1g1')
  assert.equal(uci(both, 'O-O-O'), 'e1c1')
  assert.equal(uci(both, '0-0'), 'e1g1')
  assert.equal(uci(both, '0-0-0'), 'e1c1')
  assert.equal(uci('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w Qkq - 0 1', 'O-O'), 'illegal') // right lost
  assert.equal(uci('r3kr2/8/8/8/8/8/8/R3K2R w KQq - 0 1', 'O-O'), 'illegal') // the king would cross f1, attacked
})

test('check, mate and annotation marks do not change the move', () => {
  const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'
  for (const s of ['Ra8', 'Ra8+', 'Ra8#', 'Ra8!', 'Ra8?', 'Ra8!!', 'Ra8??', 'Ra8!?', 'Ra8?!', 'Ra8#!']) assert.equal(uci(fen, s), 'a1a8', s)
  assert.equal(normalizeMove('Nxe5+!?'), 'Nxe5')
  assert.equal(normalizeMove('Pe4'), 'e4')
  assert.equal(normalizeMove('e:d5'), 'exd5')
  assert.equal(normalizeMove('a 4'), 'a4')
})

test('legality: pins, check, occupied squares', () => {
  // The knight on e2 is pinned by the rook on e7.
  assert.equal(uci('4k3/4r3/8/8/8/8/4N3/4K3 w - - 0 1', 'Nc3'), 'illegal')
  // In check from the rook: only moves that answer it.
  assert.equal(uci('4k3/8/8/8/8/8/8/r3K2R w K - 0 1', 'O-O'), 'illegal')
  assert.equal(uci('4k3/8/8/8/8/8/8/r3K2R w K - 0 1', 'Ke2'), 'e1e2')
  // A capture the book prints where nothing stands.
  const r = resolveMove(new Chess(START), 'Nxf3')
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.detail, /nothing to capture on f3/)
})

test('long algebraic', () => {
  assert.equal(uci(START, 'e2-e4'), 'e2e4')
  assert.equal(uci(START, 'Ng1-f3'), 'g1f3')
  assert.equal(uci(START, 'Ng1-e2'), 'illegal')
  assert.equal(uci('7k/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7-a8=Q'), 'a7a8q')
})

test('typos: a near miss only when one legal move fits, never inventing a capture', () => {
  // "Nb3" from the start: Na3 and Nc3 are both one letter off, so no guess.
  assert.equal(uci(START, 'Nb3', true), 'illegal')
  // A missing capture sign is read strictly (books and scans drop it).
  assert.equal(uci('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2', 'ed5'), 'malformed')
  assert.equal(uci('4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1', 'Nd5'), 'c3d5')
  // ...but a capture printed where there is nothing to take is never turned into a quiet move.
  assert.equal(uci('4k3/8/8/8/8/2N5/8/4K3 w - - 0 1', 'Nxd5', true), 'illegal')
  // One character off, and only one legal move fits: "Ne3" for Nc3 (a3 is taken by the pawn, d2 is two letters off).
  const r = resolveMove(new Chess('4k3/8/8/8/8/P7/8/1N2K3 w - - 0 1'), 'Ne3', true)
  assert.ok(r.ok && r.corrected && r.uci === 'b1c3')
  assert.equal(uci('4k3/8/8/8/8/P7/8/1N2K3 w - - 0 1', 'Ne3'), 'illegal') // not without fuzzy
})

test('"Bxc3" for the b-pawn capture only when no bishop takes there', () => {
  // After 1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. a3 Bxc3+: White has no bishop that reaches c3, so the book's "Bxc3" is bxc3.
  const fen = 'rnbqk2r/pppp1ppp/4pn2/8/2PP4/P1b5/1P2PPPP/R1BQKBNR w KQkq - 0 5'
  assert.equal(uci(fen, 'Bxc3', true), 'b2c3')
  assert.equal(uci(fen, 'Bxc3'), 'illegal') // only as a correction
  // A bishop that does take on c3 is never read as the pawn.
  assert.equal(uci('4k3/8/8/8/8/2n5/1P6/4B1K1 w - - 0 1', 'Bxc3', true), 'e1c3')
})

test('parenthesised disambiguation (older English books)', () => {
  // Knights on g7 and g3 both reach f5.
  const knights = '4k3/6n1/8/8/8/6n1/8/4K3 b - - 0 1'
  assert.equal(normalizeMove('N(g7)f5'), 'Ng7f5')
  assert.equal(uci(knights, 'N(g7)f5'), 'g7f5')
  assert.equal(uci(knights, 'N(3)f5'), 'g3f5')
  assert.equal(uci(knights, 'Nf5'), 'ambiguous')
})

test('malformed notation is told apart from illegal moves', () => {
  assert.equal(uci(START, 'Xe4'), 'malformed')
  assert.equal(uci(START, 'RC2'), 'malformed')
  assert.equal(uci(START, 'Nd5'), 'illegal')
})
