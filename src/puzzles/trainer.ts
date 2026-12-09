// Solving a puzzle move by move: the solver plays the side to move, the book's line answers for the other side.
//
// An attempt is plain data, and every step returns a new one, so the board, the buttons and the saved progress all
// read the same state. Whose turn it is is always known: 'solver' (waiting for a move on the board), 'reply' (the
// book's answer is due: the board takes no move until it has been played) or 'done' (the line is complete).
import { Chess, type Square } from 'chess.js'
import type { Side } from '../chess/types'

export interface Attempt {
  startFen: string
  /** The book's main line, in SAN: solver's moves and replies alternately, from startFen. */
  line: string[]
  /** How many moves of the line are on the board (all of them played as the book gives them). */
  ply: number
  /** Wrong moves tried during this attempt, hints asked for, and whether the solution was shown. */
  mistakes: number
  hints: number
  revealed: boolean
}

export type Turn = 'solver' | 'reply' | 'done'

export type MoveResult =
  /** Not a legal move here: the board snaps the piece back, nothing is counted. */
  | { kind: 'illegal' }
  /** It's not the solver's turn (the reply is due, or the line is done). */
  | { kind: 'locked' }
  /** A legal move that is not the book's: counted as a mistake; the board stays where it was. */
  | { kind: 'wrong'; san: string; attempt: Attempt }
  /** The book's move (or a mate, which ends the line just as well): the line goes on, or is done. */
  | { kind: 'correct'; san: string; attempt: Attempt; turn: Turn; mate?: boolean }

/**
 * Why a position can't be played (chess.js's reason: "too many black kings", "pawns on the edge rows"...), or null
 * when it can. A board the scan misread is not always a legal position, and chess.js throws on one.
 */
export function unplayable(fen: string): string | null {
  try {
    new Chess(fen)
    return null
  } catch (e) {
    return (e instanceof Error ? e.message : String(e)).replace(/^Invalid FEN:\s*/i, '')
  }
}

export function startAttempt(startFen: string, line: string[]): Attempt {
  return { startFen, line, ply: 0, mistakes: 0, hints: 0, revealed: false }
}

/** The side the solver plays: the side to move in the puzzle. */
export function solverSide(a: Attempt): Side {
  return a.startFen.split(' ')[1] === 'b' ? 'b' : 'w'
}

/** The position after the first `ply` moves of the line (all of them, by default as far as the attempt has got). */
export function positionAt(a: Attempt, ply = a.ply): Chess {
  const g = new Chess(a.startFen)
  for (const san of a.line.slice(0, ply)) g.move(san)
  return g
}

export function turnOf(a: Attempt): Turn {
  if (a.ply >= a.line.length) return 'done'
  return a.ply % 2 === 0 ? 'solver' : 'reply'
}

/** The move the book plays next, with its squares. */
export function nextMove(a: Attempt): { san: string; from: Square; to: Square; promotion?: string; piece: string } | null {
  if (a.ply >= a.line.length) return null
  const m = positionAt(a).move(a.line[a.ply])
  return { san: m.san, from: m.from, to: m.to, promotion: m.promotion, piece: m.piece }
}

/**
 * The solver moves a piece from `from` to `to`. A pawn reaching the last rank becomes what the book's move promotes
 * to when the squares are the book's (so an underpromotion can be played), else a queen.
 */
export function tryMove(a: Attempt, from: string, to: string, promotion?: string): MoveResult {
  if (turnOf(a) !== 'solver') return { kind: 'locked' }
  const g = positionAt(a)
  const want = nextMove(a)!
  const promo = want.from === from && want.to === to ? want.promotion : promotion
  let san: string
  try {
    san = g.move({ from, to, promotion: promo ?? 'q' }).san
  } catch {
    return { kind: 'illegal' }
  }
  const mate = g.isCheckmate()
  if (san === want.san || mate) {
    // A mate the book doesn't give ends the line too: there is nothing left for the other side to play.
    const line = san === want.san ? a.line : [...a.line.slice(0, a.ply), san]
    const next = { ...a, line, ply: a.ply + 1 }
    return { kind: 'correct', san, attempt: next, turn: turnOf(next), mate: mate && san !== want.san }
  }
  return { kind: 'wrong', san, attempt: { ...a, mistakes: a.mistakes + 1 } }
}

/** Plays the book's reply (only when it is due). */
export function playReply(a: Attempt): Attempt {
  return turnOf(a) === 'reply' ? { ...a, ply: a.ply + 1 } : a
}

const PIECE_NAMES: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }

/** Which piece the solver should move next: its square and name, never where it goes. */
export function hint(a: Attempt): { attempt: Attempt; square: Square; piece: string } | null {
  if (turnOf(a) !== 'solver') return null
  const m = nextMove(a)!
  return { attempt: { ...a, hints: a.hints + 1 }, square: m.from, piece: PIECE_NAMES[m.piece] }
}

/** Shows the whole line: the attempt no longer counts as solved alone. */
export function reveal(a: Attempt): Attempt {
  return { ...a, revealed: true }
}

/** Back to the puzzle's position, keeping what this attempt has cost (mistakes, hints, a solution shown). */
export function retry(a: Attempt): Attempt {
  return { ...a, ply: 0 }
}

/** The line numbered from the start position: "30…", "Rxh2+", "31.", "Kxh2" as { label, san } pairs. */
export function numberedLine(startFen: string, sans: string[]): { label: string; san: string }[] {
  const parts = startFen.split(' ')
  let n = Number(parts[5]) || 1
  let white = parts[1] !== 'b'
  return sans.map((san, i) => {
    const label = white ? `${n}.` : i === 0 ? `${n}…` : ''
    if (!white) n++
    white = !white
    return { label, san }
  })
}
