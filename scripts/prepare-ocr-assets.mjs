import { createRequire } from "node:module";
import { copyFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const tesseractRoot = dirname(require.resolve("tesseract.js/package.json"));
const coreRoot = dirname(createRequire(join(tesseractRoot, "package.json")).resolve("tesseract.js-core/package.json"));
const target = new URL("../public/ocr/runtime/", import.meta.url);
mkdirSync(target, { recursive: true });
copyFileSync(join(tesseractRoot, "dist/worker.min.js"), new URL("worker.min.js", target));
for (const variant of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
  for (const suffix of ["wasm.js", "wasm"]) {
    const name = `tesseract-core-${variant}.${suffix}`;
    if (existsSync(join(coreRoot, name))) copyFileSync(join(coreRoot, name), new URL(name, target));
  }
}
console.log("OCR Worker/WASM 已准备为同源按需资源。");
const language = new URL("../public/ocr/languages/chi_sim.traineddata.gz", import.meta.url);
if (createHash("sha256").update(readFileSync(language)).digest("hex") !== "b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c") throw new Error("Bundled OCR language data checksum mismatch");
// Vinext treats .gz files as compression sidecars, not standalone public URLs.
writeFileSync(new URL("chi_sim.traineddata", target), gunzipSync(readFileSync(language)));
