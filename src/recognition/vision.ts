// Main-thread side of the vision workers: a small pool, promise-based calls.
// Each worker runs its own board finder and model, so several pages of a book
// can be processed at once on multi-core machines.
import type { NormRect, Orientation } from '../chess/types'
import type { Recognition } from './recognizer'

export interface VisionUrls {
  model: string
  mjs: string
  wasm: string
  detector: string
}

export type VisionRequest =
  | { type: 'init'; urls: VisionUrls }
  | { type: 'detect'; id: number; rgba: Uint8ClampedArray; width: number; height: number }
  | { type: 'detectModel'; id: number; rgba: Uint8ClampedArray }
  | { type: 'recognize'; id: number; image: Picture; labelOrientation: Orientation | null; hint: Hint | null }

/** A diagram to read: an encoded image (EPUB pictures), or pixels already drawn (PDF crops). */
export type Picture = Blob | { rgba: Uint8ClampedArray; width: number; height: number }

/** Where a page finder thinks the 8x8 squares are, as fractions of the image being read. */
export interface Hint {
  x0: number
  y0: number
  x1: number
  y1: number
}

const base = import.meta.env.BASE_URL
// Book-trained model from training/ (v2: 40k generated diagrams with CTAN book
// fonts, piece sets and Unicode glyphs; 10 epochs on a Kaggle T4; 98.6% of squares
// on held-out diagrams; 4/4 test-book diagrams exact). Same input/output as
// fenshot's baseline, which stays available as ?model=vendor/models/chess-tiles-v2.onnx.
// `?model=<url>` overrides it, for comparing models on the same book.
const DEFAULT_MODEL = `${base}models/book-tiles-v2.onnx`

/** How many pages can be processed at once: leave a core for the page itself. */
export const VISION_LANES = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))

interface Slot {
  worker: Worker
  busy: number
}
const slots: Slot[] = []
let nextId = 1
const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void; slot: Slot }>()

function spawn(): Slot {
  const worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
  const slot: Slot = { worker, busy: 0 }
  worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    p.slot.busy--
    if (e.data.error) p.reject(new Error(e.data.error))
    else p.resolve(e.data.result as never)
  }
  const abs = (u: string) => new URL(u, location.href).href
  const override = new URLSearchParams(location.search).get('model')
  const urls: VisionUrls = {
    model: abs(override ?? DEFAULT_MODEL),
    mjs: abs(`${base}vendor/ort/ort-wasm-simd-threaded.mjs`),
    wasm: abs(`${base}vendor/ort/ort-wasm-simd-threaded.wasm`),
    detector: abs(`${base}models/detector-v1.onnx`),
  }
  worker.postMessage({ type: 'init', urls } satisfies VisionRequest)
  slots.push(slot)
  return slot
}

/** The least busy worker; starts another one while all are busy and the pool has room. */
function pick(): Slot {
  const idle = slots.find((s) => s.busy === 0)
  if (idle) return idle
  if (slots.length < VISION_LANES) return spawn()
  return slots.reduce((a, b) => (b.busy < a.busy ? b : a))
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

function call<T>(msg: WithoutId<Extract<VisionRequest, { id: number }>>, transfer: Transferable[] = []): Promise<T> {
  const slot = pick()
  const id = nextId++
  slot.busy++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: never) => void, reject, slot })
    slot.worker.postMessage({ ...msg, id }, transfer)
  })
}

export function warmUpWorker() {
  if (!slots.length) spawn()
}

export function detectInWorker(img: ImageData): Promise<NormRect[]> {
  return call({ type: 'detect', rgba: img.data, width: img.width, height: img.height }, [img.data.buffer])
}

/** Boards found by the trained detector, as [x0, y0, x1, y1, score] in detector-input pixels. */
export function detectModelInWorker(img: ImageData): Promise<number[][]> {
  return call({ type: 'detectModel', rgba: img.data }, [img.data.buffer])
}

export function recognizeInWorker(image: Blob | ImageData, labelOrientation: Orientation | null, hint: Hint | null = null): Promise<Recognition | null> {
  if (image instanceof Blob) return call({ type: 'recognize', image, labelOrientation, hint })
  const picture = { rgba: image.data, width: image.width, height: image.height }
  return call({ type: 'recognize', image: picture, labelOrientation, hint }, [image.data.buffer])
}
