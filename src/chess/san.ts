// Reading one move of book notation in a given position.
//
// A move is never recognised by its look alone: the notation is parsed into what it says (which piece, which
// target square, any file/rank/square that says which of several pieces moves, a capture, a promotion), then
// matched against the legal moves chess.js generates for the side to move. So checks, pins, castling rights,
// en passant and promotions are all respected, and "Rad1", "R1d1", "Nbxd2" or "Qh4e1" pick the one piece they
// name. A notation no legal move fits comes back with the reason, so callers can tell a move the position
// doesn't allow from notation that can't be read at all.
import { Chess, type Move } from 'chess.js'

export type MoveFailure = 'malformed' | 'illegal' | 'ambiguous'

export type Resolved =
  | {
      ok: true
      /** Canonical SAN, as chess.js writes it. */
      san: string
      /** Canonical UCI ("e2e4", "e7e8q"). */
      uci: string
      move: { from: string; to: string; promotion?: string }
      /** True when the notation was a near miss (a typo) that only one legal move fits. */
      corrected: boolean
    }
  | { ok: false; reason: MoveFailure; detail: string }

/** What a notation says, before it is matched to a position. */
interface Parsed {
  castle?: 'k' | 'q'
  /** Upper-case piece letter; 'P' for pawns. */
  piece: string
  fromFile?: string
  fromRank?: string
  to?: string
  capture: boolean
  promotion?: string
}

/**
 * Book notation as plain SAN: no annotations ("!?", "+", "#", "e.p."), "0-0" as "O-O", ":" as "x", no "P" before
 * a pawn move, a disambiguation in brackets ("N(g7)f5", "N(5)f6", older English books) without them, promotions written "e8Q", "e8/Q" or "e8(Q)" as "e8=Q", and no stray spaces ("a 4").
 */
export function normalizeMove(raw: string): string {
  return raw
    .replace(/\s+/g, '')
    .replace(/e\.?p\.?$/, '')
    .replace(/[+#!?‼⁇⁈⁉]+$/u, '')
    .replace(/^0-0(-0)?/, (m) => m.replace(/0/g, 'O'))
    .replace(/:/g, 'x')
    .replace(/^P(?=[a-h])/, '')
    .replace(/^([KQRBN])\(([a-h]?[1-8]?)\)/, '$1$2')
    .replace(/(?<=[a-h][18])(?:\/|\(?)([QRBN])\)?$/, '=$1')
}

const CASTLE = /^O-O(-O)?$/
// Piece move: piece, optional origin file and/or rank (disambiguation), optional capture, target.
const PIECE = /^([KQRBN])([a-h])?([1-8])?(x)?([a-h][1-8])$/
// Pawn move: "e4", "exd5", "e8=Q", "exd8=N".
const PAWN = /^([a-h])(?:(x)([a-h]))?([1-8])(?:=([QRBN]))?$/
// Long algebraic: "e2-e4", "Ng1-f3", "Rf1xf7", "e7-e8=Q".
const LONG = /^([KQRBN]?)([a-h][1-8])([-x])([a-h][1-8])(?:=?([QRBN]))?$/

/** Parses normalised notation; null when it isn't a move at all. */
export function parseMove(s: string): Parsed | null {
  let m = s.match(CASTLE)
  if (m) return { castle: m[1] ? 'q' : 'k', piece: 'K', capture: false }
  m = s.match(PIECE)
  if (m) return { piece: m[1], fromFile: m[2], fromRank: m[3], capture: !!m[4], to: m[5] }
  m = s.match(PAWN)
  if (m) return { piece: 'P', fromFile: m[1], capture: !!m[2], to: `${m[3] ?? m[1]}${m[4]}`, promotion: m[5] }
  m = s.match(LONG)
  if (m) return { piece: m[1] || '', fromFile: m[2][0], fromRank: m[2][1], capture: m[3] === 'x', to: m[4], promotion: m[5] }
  return null
}

const NAMES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' }
const isCapture = (m: Move) => m.flags.includes('c') || m.flags.includes('e')

/**
 * Whether a legal move is one the notation can mean: same piece, target, origin file/rank when given, a capture
 * when the notation says "x" (one that leaves the "x" out is still read: many books and scans drop it), and the
 * promotion piece when given. With `whole`, a promotion must name its piece.
 */
function fits(m: Move, p: Parsed, whole: boolean): boolean {
  if (p.castle) return m.flags.includes(p.castle)
  if (m.to !== p.to) return false
  // An empty piece letter is long algebraic without one: any piece standing on the origin square.
  if (p.piece && m.piece !== p.piece.toLowerCase()) return false
  // Disambiguation: the origin file and/or rank the notation gives must be the moving piece's.
  if (p.fromFile && m.from[0] !== p.fromFile) return false
  if (p.fromRank && m.from[1] !== p.fromRank) return false
  if (p.capture && !isCapture(m)) return false
  if (p.promotion ? m.promotion !== p.promotion.toLowerCase() : whole && m.promotion) return false
  return true
}

/** Every legal move the notation can mean (slow: only to explain a notation that didn't resolve). */
function candidates(chess: Chess, p: Parsed): Move[] {
  return chess.moves({ verbose: true }).filter((m) => fits(m, p, false))
}

/**
 * Plays the one legal move the notation means, or nothing. chess.js's own SAN reader finds it among the legal
 * moves (with disambiguation, over-disambiguation and a missing "x"); the move it finds must then fit everything
 * the notation says, or it is taken back. Long algebraic and full-square disambiguation ("Qh4e1") name the
 * origin square, so they are played from it.
 */
function playParsed(chess: Chess, p: Parsed, s: string): Move | null {
  let m: Move
  try {
    if (p.castle) m = chess.move(p.castle === 'k' ? 'O-O' : 'O-O-O')
    else if (p.fromFile && p.fromRank) m = chess.move({ from: p.fromFile + p.fromRank, to: p.to!, promotion: p.promotion?.toLowerCase() })
    else m = chess.move(s)
  } catch {
    return null
  }
  if (fits(m, p, true)) return m
  chess.undo()
  return null
}

function describe(chess: Chess, p: Parsed): string {
  const side = chess.turn() === 'w' ? 'White' : 'Black'
  if (p.castle) return `${side} cannot castle ${p.castle === 'k' ? 'kingside' : 'queenside'} here`
  const who = `${side} ${NAMES[p.piece] ?? 'piece'}${p.fromFile || p.fromRank ? ` on ${p.fromFile ?? ''}${p.fromRank ?? ''}` : ''}`
  if (p.capture && !chess.get(p.to as never) && !(p.piece === 'P' && chess.fen().split(' ')[3] === p.to)) return `nothing to capture on ${p.to}`
  if (chess.inCheck()) return `no legal ${who} move to ${p.to} (${side} is in check)`
  return `no legal ${who} move to ${p.to}`
}

const done = (m: Move, corrected: boolean): Resolved => ({
  ok: true,
  san: m.san,
  uci: m.from + m.to + (m.promotion ?? ''),
  move: { from: m.from, to: m.to, promotion: m.promotion },
  corrected,
})

export interface PlayOptions {
  /** Accept a near miss (a typo) that exactly one legal move fits; see resolveMove. */
  fuzzy?: boolean
  /** Work out why a notation was refused (slower). Without it, a refusal's reason is just 'illegal'. */
  explain?: boolean
}

/**
 * Plays the move a book's notation means in `chess`'s position, if exactly one legal move fits it.
 * With `fuzzy`, a notation no legal move fits but exactly one is a near miss of (one character off, "Ne3" where
 * only Nc3 is possible) is read as that move and marked `corrected`. A near miss never turns a capture the book
 * writes ("Nxe5") into a quiet move (Ne5), and never picks one of several pieces the notation doesn't name.
 */
export function playMove(chess: Chess, raw: string, { fuzzy = false, explain = true }: PlayOptions = {}): Resolved {
  const s = normalizeMove(raw)
  const p = parseMove(s)
  if (!p) return { ok: false, reason: 'malformed', detail: `"${raw}" is not move notation` }
  const m = playParsed(chess, p, s)
  if (m) return done(m, false)
  if (fuzzy) {
    // SAN tells a bishop from the b-pawn by case alone ("Bxc3" / "bxc3"), which typesetting and scans lose: when
    // no bishop move fits, a b-pawn move that does is the one meant.
    const pawn = s.startsWith('Bx') ? parseMove(`b${s.slice(1)}`) : null
    const asPawn = pawn && playParsed(chess, pawn, `b${s.slice(1)}`)
    if (asPawn) return done(asPawn, true)
    const want = s.replace(/=/, '')
    const near = chess.moves().filter((x) => (!p.capture || x.includes('x')) && nearMiss(want, x.replace(/[+#=]/g, '')))
    if (near.length === 1) return done(chess.move(near[0]), true)
  }
  if (!explain) return { ok: false, reason: 'illegal', detail: '' }
  const found = candidates(chess, p)
  if (found.length > 1) {
    const what = found[0].promotion && !p.promotion ? 'the promotion piece is missing' : `${found.map((x) => x.san).join(', ')} all fit`
    return { ok: false, reason: 'ambiguous', detail: `"${raw}" is ambiguous: ${what}` }
  }
  return { ok: false, reason: 'illegal', detail: describe(chess, p) }
}

/** The move a book's notation means in `chess`'s position (see playMove), without playing it. */
export function resolveMove(chess: Chess, raw: string, fuzzy = false): Resolved {
  const r = playMove(chess, raw, { fuzzy })
  if (r.ok) chess.undo()
  return r
}

/** One character different (same length), or the same apart from a capture sign. */
export function nearMiss(a: string, b: string): boolean {
  if (a.replace('x', '') === b.replace('x', '')) return true
  if (a.length !== b.length) return false
  // The piece must be right: "Kg8" is never "Rg8".
  if ((/^[KQRBN]/.test(a) || /^[KQRBN]/.test(b)) && a[0] !== b[0]) return false
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 1) return false
  return d === 1
}
