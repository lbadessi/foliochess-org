import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Relative base so the build works from any static host or sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  resolve: {
    alias: {
      // ONNX Runtime's WebGPU build (?gpu=1), without its wasm bundled in: that file is 27 MiB, over the host's
      // 25 MiB limit. scripts/copy-assets.mjs ships it in parts and the vision worker joins them.
      'onnxruntime-web/webgpu': fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs', import.meta.url)),
    },
  },
})
