// Copies runtime assets that must be served as static files into public/vendor.
// Runs automatically after `npm install` (see package.json "postinstall").
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const out = join(root, "public", "vendor");

const files = [
  // Stockfish 19 lite, single-threaded (GPL-3.0): works on any static host.
  ["stockfish/bin/stockfish-19-lite-single.js", "engine/stockfish.js"],
  ["stockfish/bin/stockfish-19-lite-single.wasm", "engine/stockfish.wasm"],
  // Its GPL-3.0 license text, shipped next to the engine (linked from the Credits page).
  ["stockfish/Copying.txt", "engine/COPYING.txt"],
  // Baseline tile classifier from fenshot (MIT).
  ["@scoriiu/fenshot/model/chess-tiles-v2.onnx", "models/chess-tiles-v2.onnx"],
  // ONNX Runtime Web wasm pair.
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.mjs"],
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "ort/ort-wasm-simd-threaded.wasm"],
  // Its WebGPU build's loader (used with ?gpu=1; see src/recognition/vision.worker.ts).
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs", "ort/ort-wasm-simd-threaded.asyncify.mjs"],
];

for (const [from, to] of files) {
  const dest = join(out, to);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(join(nm, from), dest);
}

// The WebGPU build's wasm is 27 MiB, over the host's 25 MiB limit per file (Cloudflare): it ships in parts,
// which the vision worker joins (GPU_WASM_PARTS there must match).
const GPU_WASM_PARTS = 2;
const gpuWasm = readFileSync(join(nm, "onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm"));
const part = Math.ceil(gpuWasm.length / GPU_WASM_PARTS);
for (let i = 0; i < GPU_WASM_PARTS; i++) {
  writeFileSync(join(out, `ort/ort-wasm-simd-threaded.asyncify.wasm.${i}`), gpuWasm.subarray(i * part, (i + 1) * part));
}
// pdf.js decoders and data (Apache-2.0, plus BSD/MIT decoder licenses shipped alongside):
// wasm/ decodes scanned-book images (CCITT fax, JBIG2, JPEG 2000); cmaps/ and
// standard_fonts/ cover PDFs whose fonts are not embedded.
const dirs = [
  ["pdfjs-dist/wasm", "pdfjs/wasm"],
  ["pdfjs-dist/cmaps", "pdfjs/cmaps"],
  ["pdfjs-dist/standard_fonts", "pdfjs/standard_fonts"],
];
for (const [from, to] of dirs) cpSync(join(nm, from), join(out, to), { recursive: true });

console.log(`copied ${files.length} runtime assets to public/vendor`);
