// Vision worker: finds boards on rendered pages and reads diagrams,
// so a whole book can be processed without freezing the page.
// Baseline model: fenshot's tile classifier (MIT), run with ONNX Runtime Web.
import { createRecognizer, resolveOrientation, rgbaToGray, type Recognizer } from '@scoriiu/fenshot'
import type { Orientation } from '../chess/types'
import type { Recognition } from './recognizer'
import { findBoardRects } from '../pdf/detect-core'
import type { VisionRequest, VisionUrls } from './vision'

// fenshot draws images on a canvas from `document`; workers have OffscreenCanvas.
;(globalThis as unknown as { document: unknown }).document ??= {
  createElement: () => new OffscreenCanvas(1, 1),
}

let urls: VisionUrls | null = null
let recognizer: Recognizer | null = null

function get(): Recognizer {
  if (!urls) throw new Error('vision worker not initialised')
  recognizer ??= createRecognizer({ modelUrl: urls.model, wasmPaths: { mjs: urls.mjs, wasm: urls.wasm } })
  return recognizer
}

async function recognizeDiagram(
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

self.onmessage = async (e: MessageEvent<VisionRequest>) => {
  const msg = e.data
  if (msg.type === 'init') {
    urls = msg.urls
    get().warmUp()
    return
  }
  try {
    if (msg.type === 'detect') {
      const gray = rgbaToGray(msg.rgba, msg.width, msg.height)
      self.postMessage({ id: msg.id, result: findBoardRects(gray) })
    } else {
      self.postMessage({ id: msg.id, result: await recognizeDiagram(msg.image, msg.labelOrientation) })
    }
  } catch (err) {
    self.postMessage({ id: msg.id, error: String(err) })
  }
}
