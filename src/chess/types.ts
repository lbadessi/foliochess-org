/** A rectangle as fractions (0..1) of the page's width and height,
 *  so it stays valid at any zoom level. */
export interface NormRect {
  x: number
  y: number
  w: number
  h: number
}

export type Side = 'w' | 'b'

/** A side-to-move marker as read from the page (see src/recognition/side-marker.ts). */
export interface MarkerReading {
  shape: 'triangle' | 'square'
  fill: 'filled' | 'outlined' | 'unclear'
  pointing: 'up' | 'down' | 'left' | 'right' | null
  /** null: a marker is there but whose move it gives is unclear (or two disagree). */
  side: Side | null
  beside: 'left' | 'right'
  level: 'top' | 'middle' | 'bottom'
  confidence: number
  doubt?: 'unclear' | 'conflict'
}
export type Orientation = 'white' | 'black'

export interface Diagram {
  id: string
  bookHash: string
  /** 1-based page number (for EPUB books: the chapter's place in the reading order). */
  page: number
  /** EPUB books only: the image the diagram is in (its path inside the book). */
  img?: string
  /** Where the board is: on the page for PDFs, inside the image for EPUBs. */
  rect: NormRect
  /** FEN piece placement of the real position (already un-flipped). */
  placement: string
  /** How the book draws the board: 'black' means Black is at the bottom. */
  orientation: Orientation
  sideToMove: Side
  /** Where the side to move came from ('marker': the ▼/△ or ■/□ the book prints beside the board). */
  sideSource: 'caption' | 'default' | 'check' | 'user' | 'moves' | 'marker'
  /** The side-to-move marker read beside the board (PDFs): null when the page was searched and none was found,
   *  absent when it hasn't been searched yet (diagrams saved before markers were read). */
  marker?: MarkerReading | null
  /** Lowest per-square confidence from the recognizer (0..1). */
  minConfidence: number
  /** Per-square confidence in A1..H8 order, for highlighting doubtful squares. */
  confidences: number[]
  /** True once the user has edited the position by hand. */
  corrected: boolean
  createdAt: number
  updatedAt: number
}
