// Position helpers: checks, FEN building, flipping, and caption reading.
import { Chess } from 'chess.js'
import type { Diagram, MarkerReading, Side } from './types'

export type Board = (string | null)[][] // [rank 8..1][file a..h]

export function placementToBoard(placement: string): Board {
  const rows = placement.split('/')
  const board: Board = []
  for (let r = 0; r < 8; r++) {
    const row: (string | null)[] = []
    for (const ch of rows[r] ?? '8') {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) row.push(null)
      else row.push(ch)
    }
    while (row.length < 8) row.push(null)
    board.push(row.slice(0, 8))
  }
  return board
}

export function boardToPlacement(board: Board): string {
  return board
    .map((row) => {
      let out = ''
      let empty = 0
      for (const sq of row) {
        if (!sq) empty++
        else {
          if (empty) out += empty
          empty = 0
          out += sq
        }
      }
      return empty ? out + empty : out
    })
    .join('/')
}

/** Rotate 180 degrees: what a white-at-bottom read of a black-at-bottom diagram needs. */
export function flipPlacement(placement: string): string {
  const board = placementToBoard(placement)
  return boardToPlacement(board.reverse().map((row) => [...row].reverse()))
}

export function getSquare(placement: string, square: string): string | null {
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1])
  return placementToBoard(placement)[8 - rank][file]
}

export function setSquare(placement: string, square: string, piece: string | null): string {
  const board = placementToBoard(placement)
  board[8 - Number(square[1])][square.charCodeAt(0) - 97] = piece
  return boardToPlacement(board)
}

/** Castling rights from king and rook home squares (a diagram has no history). */
export function inferCastling(placement: string): string {
  const b = placementToBoard(placement)
  let c = ''
  if (b[7][4] === 'K') {
    if (b[7][7] === 'R') c += 'K'
    if (b[7][0] === 'R') c += 'Q'
  }
  if (b[0][4] === 'k') {
    if (b[0][7] === 'r') c += 'k'
    if (b[0][0] === 'r') c += 'q'
  }
  return c || '-'
}

export function toFen(placement: string, side: Side): string {
  return `${placement} ${side} ${inferCastling(placement)} - 0 1`
}

export interface PositionCheck {
  ok: boolean
  problems: string[]
}

/** The checks from the plan: one king each, no pawns on the first or last
 *  rank, and the side not to move must not be in check. */
export function checkPosition(placement: string, side: Side): PositionCheck {
  const problems: string[] = []
  const board = placementToBoard(placement)
  const flat = board.flat()
  const count = (p: string) => flat.filter((x) => x === p).length
  if (count('K') !== 1) problems.push(`White has ${count('K')} kings (needs exactly 1).`)
  if (count('k') !== 1) problems.push(`Black has ${count('k')} kings (needs exactly 1).`)
  if ([...board[0], ...board[7]].some((p) => p === 'P' || p === 'p'))
    problems.push('A pawn is on the first or last rank.')
  if (count('P') > 8 || count('p') > 8) problems.push('More than 8 pawns for one side.')
  if (problems.length === 0) {
    try {
      // Put the other side to move: if that side can capture the king, the position is illegal.
      const other = new Chess(toFen(placement, side === 'w' ? 'b' : 'w'), { skipValidation: true })
      if (other.inCheck()) {
        problems.push(`${side === 'w' ? 'Black' : 'White'} is in check but it is ${side === 'w' ? 'White' : 'Black'}'s move.`)
      }
    } catch {
      problems.push('The position cannot be read as a chess position.')
    }
  }
  return { ok: problems.length === 0, problems }
}

/** When no caption says who moves: if the side that would not be moving is in
 *  check, it must be that side's move. Returns the side to use and where it came from. */
export function settleSide(placement: string, side: Side, source: Diagram['sideSource']) {
  if (source !== 'default' || checkPosition(placement, side).ok) return { side, source }
  const other: Side = side === 'w' ? 'b' : 'w'
  return checkPosition(placement, other).ok ? { side: other, source: 'check' as const } : { side, source }
}

/** Read "White to move" style captions. Returns null when nothing matches. */
export function sideFromCaption(text: string): Side | null {
  const t = text.toLowerCase().replace(/\s+/g, ' ')
  const patterns: [RegExp, Side][] = [
    [/\bwhite (to|is to) (move|play)\b/, 'w'],
    [/\bblack (to|is to) (move|play)\b/, 'b'],
    [/\bwhite (wins|draws|mates|plays and (wins|draws))\b/, 'w'],
    [/\bblack (wins|draws|mates|plays and (wins|draws))\b/, 'b'],
    [/\bw\s*\/\s*m\b|\(w\)/, 'w'],
    [/\bb\s*\/\s*m\b|\(b\)/, 'b'],
    // French, German, Spanish, Dutch captions are common in chess books.
    [/\b(les blancs jouent|trait aux blancs|weiß am zug|weiss am zug|juegan blancas|wit aan zet)\b/, 'w'],
    [/\b(les noirs jouent|trait aux noirs|schwarz am zug|juegan negras|zwart aan zet)\b/, 'b'],
  ]
  for (const [re, side] of patterns) if (re.test(t)) return side
  // Triangle markers some books print under the diagram.
  if (/[△▵]/.test(text)) return 'w'
  if (/[▲▴]/.test(text)) return 'b'
  return null
}

/** The marker as printed: ▼ △ ■ □ (◀ ▶ for a sideways triangle), ? when its fill can't be told. */
export function markerGlyph(m: MarkerReading): string {
  if (m.fill === 'unclear') return '?'
  const filled = m.fill === 'filled'
  if (m.shape === 'square') return filled ? '■' : '□'
  const glyphs = { up: ['▲', '△'], down: ['▼', '▽'], left: ['◀', '◁'], right: ['▶', '▷'] }
  return glyphs[m.pointing ?? 'up'][filled ? 0 : 1]
}

/**
 * A diagram with the side-to-move marker read beside it. A trusted marker sets the side to move unless the user or
 * the game score already did: it is the book saying whose move it is, surer than a caption read from nearby text
 * ("Black wins material" under a diagram describes the play, not always whose move it is). The reading is kept
 * either way, so a doubtful or unused marker can still be shown.
 */
export function withMarker(d: Diagram, m: MarkerReading | null, trust: number): Diagram {
  const next: Diagram = { ...d, marker: m }
  if (m?.side && m.confidence >= trust && !d.corrected && (d.sideSource === 'default' || d.sideSource === 'check' || d.sideSource === 'caption')) {
    next.sideToMove = m.side
    next.sideSource = 'marker'
  }
  return next
}

/** Where a diagram's side to move came from, for the analysis panel's subtitle. */
export function sideNote(d: Diagram): string {
  const who = d.sideToMove === 'w' ? 'White' : 'Black'
  if (d.sideSource === 'marker' && d.marker) return `${who} to move (${markerGlyph(d.marker)} beside the diagram)`
  // A marker was there but couldn't be read: say so rather than pass off the default as the book's.
  if ((d.sideSource === 'default' || d.sideSource === 'check') && d.marker && !d.marker.side)
    return `${d.marker.doubt === 'conflict' ? 'two markers disagree' : 'marker unclear'}: check who moves`
  return {
    caption: 'side to move from caption',
    default: 'side to move not printed',
    check: `${who} to move (in check)`,
    user: 'side to move set by you',
    moves: 'checked against the game score',
    marker: `${who} to move (marker)`,
  }[d.sideSource]
}

/** Diagrams saved before the side-to-move rule existed get it applied when loaded. */
export function settled(d: Diagram): Diagram {
  if (d.corrected) return d
  const s = settleSide(d.placement, d.sideToMove, d.sideSource)
  return s.side === d.sideToMove ? d : { ...d, sideToMove: s.side, sideSource: s.source }
}
