// Square highlights in the style of the online analysis boards: the selected piece's square, the last move's two
// squares, a dot on each empty square the selected piece can go to and a ring on each piece it can take.
//
// Styles are keyed by square name ("e4"), so the board places them itself on whichever way it is turned.
import { Chess, type Square } from 'chess.js'
import type { CSSProperties } from 'react'

// The colours are the theme's (src/theme.css).
export const MARK = {
  /** The selected piece's square: olive green. */
  selected: 'var(--board-mark-selected)',
  /** The last move: warm sand, a little deeper on the square a piece stands on. */
  lastFrom: 'var(--board-mark-last-from)',
  lastTo: 'var(--board-mark-last-to)',
  /** Where the selected piece can go: a dot on an empty square, a ring around a piece it takes. */
  target: 'var(--board-mark-target)',
} as const

const DOT = `radial-gradient(circle closest-side, ${MARK.target} 0 30%, transparent 33%)`
const RING = `radial-gradient(circle closest-side, transparent 0 80%, ${MARK.target} 83% 100%, transparent 100%)`

export interface Target {
  square: Square
  capture: boolean
}

/** The squares the piece on `from` can move to, if it is the side to move's; an en passant counts as a capture. */
export function targets(game: Chess, from: Square | null): Target[] {
  if (!from || game.get(from)?.color !== game.turn()) return []
  const seen = new Map<string, Target>()
  for (const m of game.moves({ square: from, verbose: true })) {
    // (A promotion is four moves to one square.)
    if (!seen.has(m.to)) seen.set(m.to, { square: m.to, capture: !!m.captured })
  }
  return [...seen.values()]
}

export interface Marks {
  selected?: Square | null
  lastMove?: { from: string; to: string } | null
}

/** The board's square styles for a selection and a last move. */
export function squareMarks(game: Chess, { selected = null, lastMove = null }: Marks): Record<string, CSSProperties> {
  const fill: Record<string, string> = {}
  if (lastMove) {
    fill[lastMove.from] = game.get(lastMove.from as Square) ? MARK.lastTo : MARK.lastFrom
    fill[lastMove.to] = game.get(lastMove.to as Square) ? MARK.lastTo : MARK.lastFrom
  }
  const moves = targets(game, selected)
  if (selected && game.get(selected)) fill[selected] = MARK.selected
  const styles: Record<string, CSSProperties> = {}
  for (const [sq, color] of Object.entries(fill)) styles[sq] = { background: color }
  for (const t of moves) {
    const under = fill[t.square]
    styles[t.square] = { background: under ? `${t.capture ? RING : DOT}, ${under}` : t.capture ? RING : DOT }
  }
  return styles
}
