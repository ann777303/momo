// 把本機語音辨識要用的檔案（transformers.js 與 ONNX Runtime）從 node_modules 複製到 vendor/
// npm install 完會自動跑；vendor/ 不進 Git，打包時才帶進安裝檔
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const files = [
  [nm('@huggingface', 'transformers', 'dist', 'transformers.min.js'), 'vendor/transformers.min.js'],
  [nm('@huggingface', 'transformers', 'LICENSE'), 'vendor/LICENSE-transformers.txt'],
  [nm('onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.asyncify.mjs'), 'vendor/ort/ort-wasm-simd-threaded.asyncify.mjs'],
  [nm('onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.asyncify.wasm'), 'vendor/ort/ort-wasm-simd-threaded.asyncify.wasm']
];
let ok = true;
for (const [src, rel] of files) {
  const dest = path.join(root, rel);
  try { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); }
  catch (e) { ok = false; console.warn('[vendor] 找不到', src); }
}
fs.writeFileSync(path.join(root, 'vendor', 'ort', 'LICENSE.txt'), 'ONNX Runtime Web (onnxruntime-web)\nCopyright (c) Microsoft Corporation.\nLicensed under the MIT License: https://github.com/microsoft/onnxruntime/blob/main/LICENSE\n');
console.log(ok ? '[vendor] 語音辨識檔案準備好了' : '[vendor] 有檔案沒找到，即時聽寫會無法使用');
