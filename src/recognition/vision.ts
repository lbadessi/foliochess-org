// Main-thread side of the vision worker: one worker, promise-based calls.
import type { NormRect, Orientation } from '../chess/types'
import type { Recognition } from './recognizer'

export interface VisionUrls {
  model: string
  mjs: string
  wasm: string
}

export type VisionRequest =
  | { type: 'init'; urls: VisionUrls }
  | { type: 'detect'; id: number; rgba: Uint8ClampedArray; width: number; height: number }
  | { type: 'recognize'; id: number; image: Blob; labelOrientation: Orientation | null }

const base = import.meta.env.BASE_URL
// Book-trained model from training/ (v2: 40k generated diagrams with CTAN book
// fonts, piece sets and Unicode glyphs; 10 epochs on a Kaggle T4; 98.6% of squares
// on held-out diagrams; 4/4 test-book diagrams exact). Same input/output as
// fenshot's baseline, which stays available as ?model=vendor/models/chess-tiles-v2.onnx.
// `?model=<url>` overrides it, for comparing models on the same book.
const DEFAULT_MODEL = `${base}models/book-tiles-v2.onnx`

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()

function get(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if (e.data.error) p.reject(new Error(e.data.error))
    else p.resolve(e.data.result as never)
  }
  const abs = (u: string) => new URL(u, location.href).href
  const override = new URLSearchParams(location.search).get('model')
  const urls: VisionUrls = {
    model: abs(override ?? DEFAULT_MODEL),
    mjs: abs(`${base}vendor/ort/ort-wasm-simd-threaded.mjs`),
    wasm: abs(`${base}vendor/ort/ort-wasm-simd-threaded.wasm`),
  }
  worker.postMessage({ type: 'init', urls } satisfies VisionRequest)
  return worker
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

function call<T>(msg: WithoutId<Extract<VisionRequest, { id: number }>>, transfer: Transferable[] = []): Promise<T> {
  const w = get()
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: never) => void, reject })
    w.postMessage({ ...msg, id }, transfer)
  })
}

export function warmUpWorker() {
  get()
}

export function detectInWorker(img: ImageData): Promise<NormRect[]> {
  return call({ type: 'detect', rgba: img.data, width: img.width, height: img.height }, [img.data.buffer])
}

export function recognizeInWorker(image: Blob, labelOrientation: Orientation | null): Promise<Recognition | null> {
  return call({ type: 'recognize', image, labelOrientation })
}
