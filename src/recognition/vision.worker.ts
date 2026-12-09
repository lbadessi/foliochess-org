// Vision worker: finds boards on rendered pages and reads diagrams,
// so a whole book can be processed without freezing the page.
// Uses fenshot (MIT) for board search and tile format, ONNX Runtime Web for both models.
import {
  CONFIDENCE_FLOOR,
  extractTiles,
  probsToPlacement,
  recognizeGray,
  resolveOrientation,
  rgbaToGray,
  type BoardCorners,
  type GrayImage,
  type TileClassifier,
} from '@scoriiu/fenshot'
import type { Orientation } from '../chess/types'
import type { Recognition } from './recognizer'
import { findBoardRects } from '../pdf/detect-core'
import { decodeDetections, DET_H, DET_W } from '../pdf/detect-model'
import type { Hint, Picture, VisionRequest, VisionUrls } from './vision'

let urls: VisionUrls | null = null

async function ort() {
  if (!urls) throw new Error('vision worker not initialised')
  const m = await import('onnxruntime-web/wasm')
  m.env.wasm.wasmPaths = { mjs: urls.mjs, wasm: urls.wasm }
  return m
}

type Session = import('onnxruntime-web').InferenceSession
let detector: Promise<Session> | null = null
let tiles: Promise<Session> | null = null

/** A model's session, created once; a failed load (a network blip while preloading) is tried again next time. */
function session(get: () => Promise<Session> | null, set: (s: Promise<Session> | null) => void, url: () => string) {
  let s = get()
  if (!s) {
    s = ort().then((o) => o.InferenceSession.create(url(), { executionProviders: ['wasm'] }))
    set(s)
    s.catch(() => get() === s && set(null))
  }
  return s
}
const detectorSession = () => session(() => detector, (s) => (detector = s), () => urls!.detector)
const tilesSession = () => session(() => tiles, (s) => (tiles = s), () => urls!.model)

/** The trained page detector (training/train_detector.py), run with the same ORT build as the recognizer. */
async function runDetector(rgba: Uint8ClampedArray) {
  const o = await ort()
  const session = await detectorSession()
  const page = new Float32Array(DET_W * DET_H)
  for (let i = 0; i < page.length; i++) {
    page[i] = (0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]) / 255
  }
  const out = await session.run({ page: new o.Tensor('float32', page, [1, 1, DET_H, DET_W]) })
  return decodeDetections(out.heat.data as Float32Array, out.size.data as Float32Array, out.offset.data as Float32Array)
}

/** fenshot's tile classifier format: 64 tiles of 32x32 in, 13 class probabilities each out. */
async function classifier(gray: GrayImage): Promise<TileClassifier> {
  const o = await ort()
  const session = await tilesSession()
  return async (c) => {
    const out = await session.run({ tiles: new o.Tensor('float32', extractTiles(gray, c), [64, 1024]) })
    return probsToPlacement(out.probs.data as Float32Array)
  }
}

async function toGray(image: Picture): Promise<GrayImage> {
  if (!(image instanceof Blob)) return rgbaToGray(image.rgba, image.width, image.height)
  const bmp = await createImageBitmap(image)
  const canvas = new OffscreenCanvas(bmp.width, bmp.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  return rgbaToGray(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
}

const plausible = (placement: string) =>
  [...placement].filter((c) => c === 'K').length === 1 && [...placement].filter((c) => c === 'k').length === 1

/**
 * fenshot's search for the board inside the crop, plus, when that read is
 * doubtful, the board box the page detector already found (and its grid-snapped
 * version). Labels and frames next to a board can pull fenshot's search off by
 * a file; the detector's box is usually right. The most confident read wins.
 */
async function read(image: Picture, hint: Hint | null) {
  const gray = await toGray(image)
  const classify = await classifier(gray)
  type Read = Awaited<ReturnType<TileClassifier>> & { corners: BoardCorners; plausible: boolean; reliable: boolean }
  const st: { best: Read | null } = { best: null }
  const consider = (r: Read) => {
    const b = st.best
    if (!b || (r.plausible && !b.plausible) || (r.plausible === b.plausible && r.meanConfidence > b.meanConfidence)) st.best = r
  }
  const hintReads = async () => {
    if (!hint) return
    const box = { x0: hint.x0 * gray.width, y0: hint.y0 * gray.height, x1: hint.x1 * gray.width, y1: hint.y1 * gray.height }
    const r = await classify(box)
    const ok = plausible(r.placement)
    consider({ ...r, corners: box, plausible: ok, reliable: ok && r.minConfidence >= CONFIDENCE_FLOOR })
  }
  // The page detector already boxed the board: read that box first (one model run,
  // enough for about half the boards).
  // Only when that read is doubtful, run fenshot's full search inside the crop.
  await hintReads()
  if (!st.best?.reliable) {
    const scan = await recognizeGray(gray, classify)
    if (scan) consider({ ...scan })
  }
  const best = st.best
  return best && { ...best, frame: { width: gray.width, height: gray.height } }
}

async function recognizeDiagram(
  image: Picture,
  labelOrientation: Orientation | null,
  hint: Hint | null,
): Promise<Recognition | null> {
  const result = await read(image, hint)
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
    // Load both models now, before the first page arrives (errors surface on first use).
    void Promise.all([detectorSession(), tilesSession()])
      .catch(() => undefined)
      .then(() => self.postMessage({ ready: true }))
    return
  }
  try {
    if (msg.type === 'detectModel') {
      self.postMessage({ id: msg.id, result: await runDetector(msg.rgba) })
    } else if (msg.type === 'detect') {
      const gray = rgbaToGray(msg.rgba, msg.width, msg.height)
      self.postMessage({ id: msg.id, result: findBoardRects(gray) })
    } else {
      self.postMessage({ id: msg.id, result: await recognizeDiagram(msg.image, msg.labelOrientation, msg.hint) })
    }
  } catch (err) {
    self.postMessage({ id: msg.id, error: String(err) })
  }
}
