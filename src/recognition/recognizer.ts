// Reads a chess diagram image into a piece placement.
// The work runs in the vision worker (vision.worker.ts); this is its interface.
import type { Orientation } from '../chess/types'
import { recognizeInWorker, warmUpWorker, type Hint } from './vision'

export function warmUpRecognizer() {
  warmUpWorker()
}

export interface Recognition {
  /** Placement read as if White were at the bottom. */
  rawPlacement: string
  /** Placement after orientation is resolved. */
  placement: string
  orientation: Orientation
  orientationSource: 'labels' | 'pawns'
  minConfidence: number
  confidences: number[]
  reliable: boolean
  plausible: boolean
  /** Where the board was found, as fractions of the image (0..1). */
  box: { x0: number; y0: number; x1: number; y1: number } | null
}

/**
 * @param image  the cropped diagram (a little margin around it is fine)
 * @param labelOrientation orientation read from a–h / 1–8 labels, if any
 * @param hint where a page finder put the 8x8 squares, as fractions of `image`
 */
export function recognizeDiagram(image: Blob | ImageData, labelOrientation: Orientation | null, hint: Hint | null = null): Promise<Recognition | null> {
  return recognizeInWorker(image, labelOrientation, hint)
}
