// 本機語音辨識（Whisper，透過 transformers.js 在這台電腦上跑，不會把聲音傳出去）
// 第一次使用時從 Hugging Face 下載模型（約 80MB），之後存在電腦裡，離線也能用。
import { pipeline, env } from '../vendor/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
env.backends.onnx.wasm.wasmPaths = {
  wasm: new URL('../vendor/ort/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href,
  mjs: new URL('../vendor/ort/ort-wasm-simd-threaded.asyncify.mjs', import.meta.url).href
};
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

const MODEL = 'onnx-community/whisper-base_timestamped';
let asr = null, loading = null, wordOK = true;

function load() {
  if (asr) return Promise.resolve(asr);
  if (!loading) {
    loading = pipeline('automatic-speech-recognition', MODEL, {
      device: 'wasm',
      dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
      progress_callback: (p) => { if (p && p.status === 'progress') postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total }); }
    }).then((p) => { asr = p; postMessage({ type: 'ready' }); return p; })
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (!m || m.type !== 'run') return;
  try {
    const p = await load();
    let out;
    if (wordOK) {
      try { out = await p(m.audio, { return_timestamps: 'word', task: 'transcribe', language: m.lang || 'en' }); }
      catch (err) { wordOK = false; }   // 這個模型不支援逐字時間：改成整句
    }
    if (!out) out = await p(m.audio, { return_timestamps: true, task: 'transcribe', language: m.lang || 'en' });
    postMessage({ type: 'result', out: { text: out.text, chunks: out.chunks || [] }, start: m.start, sent: m.sent });
  } catch (err) {
    postMessage({ type: 'error', msg: String((err && err.message) || err).slice(0, 120) });
  }
};
