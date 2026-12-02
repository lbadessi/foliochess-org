// Reads a chess diagram image into a piece placement.
// Baseline model: fenshot's tile classifier (MIT), run with ONNX Runtime Web.
// Our own retrained model (training/) will replace the .onnx file later;
// the input format (64 grayscale 32x32 tiles, 13 classes) stays the same.
import { createRecognizer, resolveOrientation, type Recognizer } from '@scoriiu/fenshot'
import type { Orientation } from '../chess/types'

const base = import.meta.env.BASE_URL
let recognizer: Recognizer | null = null

function get(): Recognizer {
  recognizer ??= createRecognizer({
    modelUrl: new URL(`${base}vendor/models/chess-tiles-v2.onnx`, location.href).href,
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
  }
}

function flip(placement: string) {
  return placement.split('/').reverse().map((r) => [...r].reverse().join('')).join('/')
}
