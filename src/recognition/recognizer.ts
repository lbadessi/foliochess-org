// Reads a chess diagram image into a piece placement.
// Baseline model: fenshot's tile classifier (MIT), run with ONNX Runtime Web.
// Our own retrained model (training/) will replace the .onnx file later;
// the input format (64 grayscale 32x32 tiles, 13 classes) stays the same.
import { createRecognizer, resolveOrientation, type Recognizer } from '@scoriiu/fenshot'
import type { Orientation } from '../chess/types'

const base = import.meta.env.BASE_URL
let recognizer: Recognizer | null = null

// Book-trained model from training/ (v2: 40k generated diagrams with CTAN book
// fonts, piece sets and Unicode glyphs; 10 epochs on a Kaggle T4; 98.6% of squares
// on held-out diagrams; 4/4 test-book diagrams exact). Same input/output as
// fenshot's baseline, which stays available as ?model=vendor/models/chess-tiles-v2.onnx.
// `?model=<url>` overrides it, for comparing models on the same book.
const DEFAULT_MODEL = `${base}models/book-tiles-v2.onnx`

function get(): Recognizer {
  const override = new URLSearchParams(location.search).get('model')
  recognizer ??= createRecognizer({
    modelUrl: new URL(override ?? DEFAULT_MODEL, location.href).href,
    wasmPaths: {
      mjs: new URL(`${base}vendor/ort/ort-wasm-simd-threaded.mjs`, location.href).href,
      wasm: new URL(`${base}vendor/ort/ort-wasm-simd-threaded.wasm`, location.href).href,
    },
  })
  return recognizer
}

export function warmUpRecognizer() {
  get().warmUp()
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
 */
export async function recognizeDiagram(
  image: Blob,
  labelOrientation: Orientation | null,
): Promise<Recognition | null> {
  const result = await get().recognize(image)
  if (!result) return null
  let placement = result.placement
  let orientation: Orientation
  let orientationSource: Recognition['orientationSource']
  if (labelOrientation) {
    orientation = labelOrientation
    orientationSource = 'labels'
    if (orientation === 'black') placement = flip(placement)
  } else {
    const r = resolveOrientation(result.placement)
    placement = r.placement
    orientation = r.orientation
    orientationSource = 'pawns'
  }
  return {
    rawPlacement: result.placement,
    placement,
    orientation,
    orientationSource,
    minConfidence: result.minConfidence,
    // Confidences come in A1..H8 order of the raw read; a 180° flip reverses them.
    confidences: orientation === 'black' ? [...result.confidences].reverse() : result.confidences,
    reliable: result.reliable,
    plausible: result.plausible,
    box: result.frame
      ? {
          x0: result.corners.x0 / result.frame.width,
          y0: result.corners.y0 / result.frame.height,
          x1: result.corners.x1 / result.frame.width,
          y1: result.corners.y1 / result.frame.height,
        }
      : null,
  }
}

function flip(placement: string) {
  return placement.split('/').reverse().map((r) => [...r].reverse().join('')).join('/')
}
