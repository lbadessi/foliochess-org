// Pawn promotion: whether a move needs the reader to choose a piece, and where the chooser goes on the board.
// Legality is chess.js's own: a move is a promotion only when chess.js lists it as one from this position.
import type { Chess, Square } from 'chess.js'
import type { Orientation } from './types'

export type PromotionPiece = 'q' | 'n' | 'r' | 'b'

/** The pieces a pawn can become, in the order the chooser shows them (queen nearest the promotion square). */
export const PROMOTION_PIECES: readonly PromotionPiece[] = ['q', 'n', 'r', 'b']

export const PIECE_NAME: Record<PromotionPiece, string> = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' }

/** A move waiting for the reader's choice of piece, on the position it was tried on. */
export interface PendingPromotion {
  fen: string
  from: Square
  to: Square
}

/** True when moving `from` → `to` is a legal promotion here: the reader must then pick the piece. */
export function needsPromotion(game: Chess, from: string, to: string): boolean {
  return game.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && !!m.promotion)
}

/**
 * Where the chooser's four cells go, as the board shows them: the promotion square's column, from its edge toward the
 * middle (queen on the promotion square itself). Fractions of the board, 0–7 from the top-left as shown.
 */
export function pickerCells(to: string, orientation: Orientation): { col: number; row: number }[] {
  const file = to.charCodeAt(0) - 97
  const rank = Number(to[1])
  const col = orientation === 'white' ? file : 7 - file
  const edge = orientation === 'white' ? 8 - rank : rank - 1
  const step = edge === 0 ? 1 : -1
  return PROMOTION_PIECES.map((_, i) => ({ col, row: edge + i * step }))
}
