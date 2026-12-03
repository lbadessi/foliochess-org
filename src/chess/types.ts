/** A rectangle as fractions (0..1) of the page's width and height,
 *  so it stays valid at any zoom level. */
export interface NormRect {
  x: number
  y: number
  w: number
  h: number
}

export type Side = 'w' | 'b'
export type Orientation = 'white' | 'black'

export interface Diagram {
  id: string
  bookHash: string
  /** 1-based page number. */
  page: number
  rect: NormRect
  /** FEN piece placement of the real position (already un-flipped). */
  placement: string
  /** How the book draws the board: 'black' means Black is at the bottom. */
  orientation: Orientation
  sideToMove: Side
  /** Where the side to move came from. */
  sideSource: 'caption' | 'default' | 'check' | 'user'
  /** Lowest per-square confidence from the recognizer (0..1). */
  minConfidence: number
  /** Per-square confidence in A1..H8 order, for highlighting doubtful squares. */
  confidences: number[]
  /** True once the user has edited the position by hand. */
  corrected: boolean
  createdAt: number
  updatedAt: number
}
