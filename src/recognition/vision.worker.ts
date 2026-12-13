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
import type { Hint, Picture, VisionReady, VisionRequest, VisionUrls } from './vision'

let urls: VisionUrls | null = null

type Ort = typeof import('onnxruntime-web')
type Runtime = { o: Ort; providers: string[] }
let runtime: Promise<Runtime> | null = null

/** ONNX Runtime: its WebGPU build with ?gpu=1 when the browser offers a graphics card, else (and by default) wasm. */
function ort(): Promise<Runtime> {
  if (!urls) return Promise.reject(new Error('vision worker not initialised'))
  const gpu = urls.gpu
  runtime ??= (async () => (gpu && (await gpuRuntime(gpu))) || wasmRuntime())()
  return runtime
}

async function wasmRuntime(): Promise<Runtime> {
  const o = await import('onnxruntime-web/wasm')
  o.env.wasm.wasmPaths = { mjs: urls!.mjs, wasm: urls!.wasm }
  return { o, providers: ['wasm'] }
}

/** The WebGPU build, or null (and the wasm build is used, silently) when the browser can't run it. */
async function gpuRuntime(gpu: NonNullable<VisionUrls['gpu']>): Promise<Runtime | null> {
  try {
    const api = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    if (!api || !(await api.requestAdapter())) return null
    const o = await import('onnxruntime-web/webgpu')
    // The wasm comes in parts (see scripts/copy-assets.mjs): join them.
    const parts = await Promise.all(
      gpu.wasm.map(async (u) => {
        const r = await fetch(u)
        if (!r.ok) throw new Error(`${u}: ${r.status}`)
        return new Uint8Array(await r.arrayBuffer())
      }),
    )
    const wasm = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    parts.reduce((at, p) => (wasm.set(p, at), at + p.length), 0)
    o.env.wasm.wasmPaths = { mjs: gpu.mjs }
    o.env.wasm.wasmBinary = wasm
    return { o, providers: ['webgpu', 'wasm'] }
  } catch {
    return null
  }
}

type Model = { o: Ort; session: import('onnxruntime-web').InferenceSession }
let detector: Promise<Model> | null = null
let tiles: Promise<Model> | null = null

/** A model's session, created once; a failed load (a network blip while preloading) is tried again next time. */
function load(get: () => Promise<Model> | null, set: (s: Promise<Model> | null) => void, url: () => string) {
  let s = get()
  if (!s) {
    s = create(url())
    set(s)
    s.catch(() => get() === s && set(null))
  }
  return s
}

async function create(url: string): Promise<Model> {
  const rt = await ort()
  try {
    return { o: rt.o, session: await rt.o.InferenceSession.create(url, { executionProviders: rt.providers }) }
  } catch (e) {
    if (!rt.providers.includes('webgpu')) throw e
    // The graphics card failed on this model: run it, and any model loaded after it, on the processor.
    runtime = wasmRuntime()
    const { o } = await runtime
    return { o, session: await o.InferenceSession.create(url, { executionProviders: ['wasm'] }) }
  }
}
const detectorModel = () => load(() => detector, (s) => (detector = s), () => urls!.detector)
const tilesModel = () => load(() => tiles, (s) => (tiles = s), () => urls!.model)

/**
 * Which way the models ended up running. ONNX Runtime skips a backend that fails to start and goes on with the
 * next one listed, silently; its WebGPU device exists only if that backend started. (The typings say a promise;
 * 1.31 gives the device itself. Either is accepted, and one that never settles counts as no device.)
 */
async function provider(): Promise<VisionReady['provider']> {
  const { o } = await tilesModel()
  const gpu = o.env.webgpu as { device?: unknown } | undefined
  if (!gpu?.device) return 'wasm'
  const device = await Promise.race([Promise.resolve(gpu.device).catch(() => null), new Promise((r) => setTimeout(r, 200, null))])
  return device ? 'webgpu' : 'wasm'
}

/** Model run time not yet reported to the page (sent with the next reply). */
let runMs = 0
async function run(m: Model, feeds: Parameters<Model['session']['run']>[0]) {
  const t = performance.now()
  const out = await m.session.run(feeds)
  runMs += performance.now() - t
  return out
}

/** The trained page detector (training/train_detector.py), run with the same ORT build as the recognizer. */
async function runDetector(rgba: Uint8ClampedArray) {
  const m = await detectorModel()
  const page = new Float32Array(DET_W * DET_H)
  for (let i = 0; i < page.length; i++) {
    page[i] = (0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]) / 255
  }
  const out = await run(m, { page: new m.o.Tensor('float32', page, [1, 1, DET_H, DET_W]) })
  return decodeDetections(out.heat.data as Float32Array, out.size.data as Float32Array, out.offset.data as Float32Array)
}

/** fenshot's tile classifier format: 64 tiles of 32x32 in, 13 class probabilities each out. */
/** The square classifier's 64x13 probabilities for the board at `c`. */
type SquareProbs = (c: BoardCorners) => Promise<Float32Array>

async function squareProbs(gray: GrayImage): Promise<SquareProbs> {
  const m = await tilesModel()
  return async (c) => {
    const out = await run(m, { tiles: new m.o.Tensor('float32', extractTiles(gray, c), [64, 1024]) })
    return out.probs.data as Float32Array
  }
}

/** Where a read grid is nudged, in fractions of a square: a pixel or two either way on a typical crop. */
const NUDGE = 0.03

/**
 * The board at `c`, read again with its grid nudged a little left, right, up and down, the five reads' probabilities
 * averaged. The classifier can be sure of a square at one grid position and wrong a pixel away (an outlined king on
 * a grey square read as a black king, with the grid 2 px lower than on another machine): the average does not hang
 * on one exact position.
 */
async function steadyRead(probs: SquareProbs, c: BoardCorners) {
  const dx = ((c.x1 - c.x0) / 8) * NUDGE
  const dy = ((c.y1 - c.y0) / 8) * NUDGE
  const boxes = [c, ...[[dx, 0], [-dx, 0], [0, dy], [0, -dy]].map(([x, y]) => ({ x0: c.x0 + x, y0: c.y0 + y, x1: c.x1 + x, y1: c.y1 + y }))]
  const all = await Promise.all(boxes.map(probs))
  const mean = new Float32Array(all[0].length)
  for (const p of all) for (let i = 0; i < p.length; i++) mean[i] += p[i] / all.length
  return probsToPlacement(mean)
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
  const probs = await squareProbs(gray)
  const classify: TileClassifier = async (c) => probsToPlacement(await probs(c))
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
  // Still doubtful: read the best board again with its grid nudged (four more model runs, only for these boards).
  // It replaces the single read only when it is clearly better: one king each where that was not, or every square
  // read surely where that was not. Between two doubtful reads a slightly higher confidence is noise, and on scanned
  // books it picked a phantom piece as often as it dropped one, so the single read stays.
  const first = st.best
  if (first && !first.reliable) {
    const r = await steadyRead(probs, first.corners)
    const ok = plausible(r.placement)
    const steady = { ...r, corners: first.corners, plausible: ok, reliable: ok && r.minConfidence >= CONFIDENCE_FLOOR }
    if ((steady.plausible && !first.plausible) || steady.reliable) st.best = steady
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
    void Promise.all([detectorModel(), tilesModel()])
      .then(provider)
      .catch((): VisionReady['provider'] => 'wasm')
      .then((p) => self.postMessage({ ready: true, provider: p } satisfies VisionReady))
    return
  }
  const reply = (result: unknown) => {
    self.postMessage({ id: msg.id, result, ms: runMs })
    runMs = 0
  }
  try {
    if (msg.type === 'detectModel') {
      reply(await runDetector(msg.rgba))
    } else if (msg.type === 'detect') {
      reply(findBoardRects(rgbaToGray(msg.rgba, msg.width, msg.height)))
    } else {
      reply(await recognizeDiagram(msg.image, msg.labelOrientation, msg.hint))
    }
  } catch (err) {
    self.postMessage({ id: msg.id, error: String(err) })
  }
}
