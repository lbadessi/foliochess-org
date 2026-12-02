// Output decoding for the trained diagram detector (training/train_detector.py).
// Mirrors decode() there: peaks of the centre heat map, box size and offset
// at each peak, then overlap suppression.
export const DET_W = 384
export const DET_H = 512
const STRIDE = 16
const GW = DET_W / STRIDE
const GH = DET_H / STRIDE
export const DET_THRESHOLD = 0.3

export function decodeDetections(heat: Float32Array, size: Float32Array, offset: Float32Array, thr = DET_THRESHOLD): number[][] {
  const boxes: number[][] = []
  const at = (y: number, x: number) => heat[y * GW + x]
  for (let iy = 0; iy < GH; iy++) {
    for (let ix = 0; ix < GW; ix++) {
      const p = at(iy, ix)
      if (p < thr) continue
      let peak = true
      for (let dy = -1; dy <= 1 && peak; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const y = iy + dy
          const x = ix + dx
          if (y >= 0 && y < GH && x >= 0 && x < GW && at(y, x) > p) {
            peak = false
            break
          }
        }
      }
      if (!peak) continue
      const k = iy * GW + ix
      const w = Math.exp(size[k]) * STRIDE
      const h = Math.exp(size[GH * GW + k]) * STRIDE
      const cx = (ix + offset[k]) * STRIDE
      const cy = (iy + offset[GH * GW + k]) * STRIDE
      boxes.push([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, p])
    }
  }
  boxes.sort((a, b) => b[4] - a[4])
  const keep: number[][] = []
  for (const b of boxes) if (keep.every((k) => iou(b, k) < 0.3)) keep.push(b)
  return keep
}

function iou(a: number[], b: number[]) {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]))
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const i = ix * iy
  return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)
}
