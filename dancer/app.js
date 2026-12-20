'use strict';
const D = window.dancer;
const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = (s) => { if (!isFinite(s) || s < 0) s = 0; return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

// 設定和角色都來自默默的「OC 跳舞」分頁；這個視窗只負責讓角色在桌面上跳、冒歌詞泡泡
let cfg = { chars: [], mode: 'groove', amp: 1, sync: false, move: 'single', showBubble: true, bubbleChar: null, karaoke: true, translate: true, asr: true, asrLang: 'auto' };
const views = new Map();
function savePos(list) { D.send('dancer:pos', list.map((c) => ({ id: c.id, x: Math.round(c.x), y: Math.round(c.y) }))); }

// ================= 滑鼠穿透 =================
let ignoring = true, dragging = false;
function setIgnore(v) { if (v === ignoring) return; ignoring = v; D.send('dancer:ignore', v); }
document.addEventListener('mousemove', (e) => {
  if (dragging) return;
  setIgnore(!(e.target instanceof Element && e.target.closest('.char')));
});
document.addEventListener('mouseleave', () => { if (!dragging) setIgnore(true); });

// ================= 角色 =================
function placeChar(c) { const v = views.get(c.id); if (v) { v.el.style.left = `${c.x}px`; v.el.style.top = `${c.y}px`; } }
function styleChar(c) {
  const v = views.get(c.id); if (!v) return;
  v.img.style.width = `${c.size}px`;
  v.img.style.transform = c.flip ? 'scaleX(-1)' : '';
  v.name.textContent = c.name;
}
function renderStage() {
  const stage = $('#stage');
  stage.textContent = '';
  views.clear();
  cfg.chars.forEach((c) => {
    const el = document.createElement('div'); el.className = 'char';
    const body = document.createElement('div'); body.className = 'body';
    const img = document.createElement('img'); img.src = c.url; img.alt = c.name; img.draggable = false;
    const name = document.createElement('div'); name.className = 'name';
    body.appendChild(img); el.append(body, name); stage.appendChild(el);
    views.set(c.id, { el, body, img, name });
    styleChar(c); placeChar(c); bindDrag(el, c);
  });
}
function bindDrag(el, c) {
  let st = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); el.setPointerCapture(e.pointerId); dragging = true;
    const group = cfg.move === 'together' ? cfg.chars : [c];
    st = { sx: e.clientX, sy: e.clientY, items: group.map((g) => ({ g, x: g.x, y: g.y })) };
    el.classList.add('dragging');
  });
  el.addEventListener('pointermove', (e) => {
    if (!st) return;
    const dx = e.clientX - st.sx, dy = e.clientY - st.sy;
    st.items.forEach(({ g, x, y }) => { g.x = clamp(x + dx, 20, innerWidth - 20); g.y = clamp(y + dy, 60, innerHeight); placeChar(g); });
  });
  const end = () => { if (!st) return; const moved = st.items.map((x) => x.g); st = null; dragging = false; el.classList.remove('dragging'); savePos(moved); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); D.send('dancer:settings'); });
}
function lineUp() {
  let x = innerWidth - 40;
  [...cfg.chars].reverse().forEach((c) => { const w = c.size * 0.9; c.x = clamp(x - w / 2, 20, innerWidth - 20); c.y = innerHeight - 10; x -= w + 10; placeChar(c); });
  savePos(cfg.chars);
}
function renderAllChars() { renderStage(); }

// ================= 系統聲音 → 節拍 =================
let audio = { ok: false };
async function initAudio() {
  try {
    if (audio.stream) audio.stream.getTracks().forEach((t) => t.stop());
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    stream.getVideoTracks().forEach((t) => t.stop());
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error('沒有音訊');
    const ctx = audio.ctx || new AudioContext();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const an = ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.5;
    src.connect(an);
    // 即時聽寫用：把聲音收進來（輸出接到音量 0，不會重複播放）
    const tap = ctx.createScriptProcessor(4096, 1, 1), mute = ctx.createGain();
    mute.gain.value = 0; src.connect(tap); tap.connect(mute); mute.connect(ctx.destination);
    tap.onaudioprocess = (ev) => asrFeed(ev.inputBuffer.getChannelData(0), ctx.sampleRate);
    audio = { ok: true, ctx, an, stream, freq: new Uint8Array(an.frequencyBinCount), time: new Float32Array(an.fftSize) };
    track.addEventListener('ended', () => { audio.ok = false; });
  } catch (err) {
    console.warn('audio capture failed', err);
    audio.ok = false;
  }
}

const A = { level: 0, peak: 0.05, hist: [], lastBeat: 0, intervals: [], period: 0.5, phase: 0, kick: 0 };
const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function analyze(dt, now) {
  let target = 0;
  if (audio.ok) {
    audio.an.getFloatTimeDomainData(audio.time);
    let sum = 0; for (let i = 0; i < audio.time.length; i++) sum += audio.time[i] * audio.time[i];
    const rms = Math.sqrt(sum / audio.time.length);
    audio.an.getByteFrequencyData(audio.freq);
    const binHz = audio.ctx.sampleRate / audio.an.fftSize, lowEnd = Math.max(2, Math.round(160 / binHz));
    let low = 0; for (let i = 1; i <= lowEnd; i++) low += audio.freq[i]; low /= lowEnd * 255;
    A.peak = Math.max(rms, A.peak * 0.9995, 0.02);
    target = rms < 0.004 ? 0 : Math.min(1, (rms / A.peak) * 1.1);
    A.hist.push(low); if (A.hist.length > 45) A.hist.shift();
    const mean = A.hist.reduce((a, b) => a + b, 0) / A.hist.length;
    if (low > mean * 1.22 + 0.025 && low > 0.18 && rms > 0.004 && now - A.lastBeat > 0.27) {
      const iv = now - A.lastBeat;
      if (iv < 1.5) {
        A.intervals.push(iv); if (A.intervals.length > 16) A.intervals.shift();
        if (A.intervals.length >= 4) { let p = median(A.intervals); while (p < 0.36) p *= 2; while (p > 0.85) p /= 2; A.period += (p - A.period) * 0.3; }
      }
      A.lastBeat = now; A.kick = 1;
      A.phase -= (A.phase - Math.round(A.phase)) * 0.5;
    }
  } else if (media.playing) target = 0.65;
  A.level += (target - A.level) * Math.min(1, dt * 6);
  A.phase += dt / A.period;
  A.kick = Math.max(0, A.kick - dt * 5);
}

function motion(i, t) {
  const a = cfg.amp, L = A.level, p = (A.phase + (cfg.sync ? 0 : i * 0.37)) * Math.PI, k = A.kick;
  let y = 0, rot = 0, sx = 1, sy = 1 + Math.sin(t * 2.2 + i * 1.7) * 0.012;
  switch (cfg.mode) {
    case 'gentle': rot = Math.cos(p * 0.5) * 6 * a * L; y = -Math.abs(Math.sin(p * 0.5)) * 3 * a * L; break;
    case 'groove': rot = Math.cos(p) * 9 * a * L; y = -Math.abs(Math.sin(p)) * 10 * a * L; sy -= k * 0.06 * a * L; sx += k * 0.05 * a * L; break;
    case 'vibe': { const ti = t + (cfg.sync ? 0 : i * 2.1); rot = (Math.sin(ti * 1.3) * 0.6 + Math.sin(ti * 0.7) * 0.4) * 7 * a * L; const s = 1 + L * 0.05 * a + k * 0.04 * a * L; sx *= s; sy *= s; y = -L * 5 * a; break; }
    case 'bounce': { const h = Math.abs(Math.sin(p)); y = -h * 24 * a * L; const sq = (1 - h) * 0.1 * a * L; sy -= sq; sx += sq * 0.8; break; }
  }
  return `translateY(${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
}

// ================= 正在播放 =================
const media = { p: null, pos: 0, posAt: 0, playing: false, key: '', firstSeen: 0 };
function currentPos() { return media.pos + (media.playing ? (performance.now() - media.posAt) / 1000 : 0); }
D.on('dancer:media', (p) => {
  media.p = p;
  if (!p) { media.playing = false; return; }
  if (p.key !== media.key) { media.key = p.key; media.firstSeen = Date.now(); }
  media.playing = !p.paused;
  let pos = p.cur + (p.paused ? 0 : Math.max(0, (Date.now() - p.at) / 1000));
  if (p.kind === 'smtc' && p.cur === 0 && Date.now() - p.at > 30000) pos = (Date.now() - media.firstSeen) / 1000;   // 播放器沒回報進度時用估的
  if (p.dur > 0) pos = Math.min(pos, p.dur);
  media.pos = pos; media.posAt = performance.now();
});

let tick = 0;
// ================= 歌詞 =================
const ly = { key: '', lines: [], word: false, label: '', synced: true, offset: 0, idx: -9, loading: false, none: false, spans: [], cur: null };
let statusMsg = '', statusAt = 0;
function setStatus(t) { statusMsg = t; statusAt = Date.now(); }
function lyricStatus() { return statusText(); }
function statusText() {
  let t;
  if (statusMsg && Date.now() - statusAt < 6000) t = statusMsg;
  else if (!media.p) t = '等待歌曲';
  else if (ly.loading) t = '找歌詞中…';
  else if (ly.lines.length) t = `歌詞：${ly.label}${ly.word ? '，有逐字時間' : ''}`;
  else if (cfg.asr) t = asr.status || '找不到歌詞，改用即時聽寫（會比歌聲慢幾秒）';
  else t = '找不到歌詞，可以在下面手動搜尋';
  return t;
}
function applyLyrics(d) {
  if (d.key && media.key && d.key !== media.key) return;
  ly.key = d.key; ly.lines = d.lines || []; ly.word = !!d.word; ly.label = d.label || ''; ly.synced = d.synced !== false;
  ly.loading = !!d.loading; ly.none = !!d.none; ly.idx = -9;
  if ('offset' in d) ly.offset = d.offset || 0;
  if (d.loading || d.none) { asr.lines = []; }
}
D.on('dancer:lyrics', applyLyrics);
D.on('dancer:tr', (d) => { if (d.key !== ly.key || !Array.isArray(d.tr)) return; ly.lines.forEach((l, i) => { if (d.tr[i]) l.tr = d.tr[i]; }); ly.idx = -9; setStatus('歌詞翻譯好了'); });
D.on('dancer:status', setStatus);
D.on('dancer:offset', (v) => { ly.offset = +v || 0; ly.idx = -9; });

function cleanTitle(t) {
  let s = String(t || '');
  const m = s.match(/[「『]([^」』]+)[」』]/); if (m) return m[1];
  return s.replace(/【[^】]*】|\[[^\]]*\]|（[^）]*）|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

// 一句歌詞拆成一個一個字（中日韓一字一格，英文一個單字一格）
const TOKEN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]+|\s+/g;
function wordsOf(line, next) {
  if (line._w) return line._w;
  if (line.words && line.words.length) {
    line._w = line.words.map((w) => ({ t: w.t, d: w.d || 0.3, w: w.w }));
  } else {
    const toks = String(line.text).match(TOKEN) || [];
    const chars = toks.reduce((n, x) => n + (/^\s+$/.test(x) ? 0 : x.length), 0) || 1;
    let span = line.d || (next ? next.t - line.t : 4);
    span = clamp(span, 0.6, Math.max(2.5, chars * 0.5)) * 0.9;
    let t = line.t;
    line._w = toks.map((x) => { const sp = /^\s+$/.test(x); const d = sp ? 0 : (x.length / chars) * span; const o = { t, d, w: x, sp }; t += d; return o; });
  }
  const last = line._w[line._w.length - 1];
  line._end = last ? last.t + last.d : line.t + 3;
  return line._w;
}

const bubble = $('#bubble'), b1 = $('#b1'), b2 = $('#b2');
function hideBubble() { bubble.hidden = true; ly.idx = -9; }
function renderLine(line, next, live) {
  b1.textContent = ''; ly.spans = [];
  const ws = wordsOf(line, next);
  if (cfg.karaoke) {
    ws.forEach((w) => {
      if (w.sp) { b1.appendChild(document.createTextNode(w.w)); return; }
      const s = document.createElement('span'); s.className = 'w'; s.textContent = w.w;
      b1.appendChild(s); ly.spans.push([s, w]);
    });
  } else b1.textContent = line.text;
  b2.textContent = cfg.translate && line.tr ? line.tr : '';
  bubble.classList.toggle('live', !!live);
}

function updateBubble() {
  const live = !ly.lines.length && cfg.asr;
  const lines = ly.lines.length ? ly.lines : (live ? asr.lines : []);
  if (!cfg.showBubble || !lines.length || !media.playing || !cfg.chars.length) { hideBubble(); return; }
  const pos = currentPos() - (live ? 0 : ly.offset);
  let idx = -1;
  for (let i = 0; i < lines.length; i++) { if (lines[i].t <= pos + 0.05) idx = i; else break; }
  const line = lines[idx], next = lines[idx + 1];
  if (!line || !line.text) { hideBubble(); return; }
  wordsOf(line, next);
  // 這句唱完很久、下一句還沒到：先收起來
  const gapHide = (next ? next.t - line._end > 4 : true) && pos > line._end + (live ? 3 : 1.5);
  if (gapHide) { hideBubble(); return; }
  if (idx !== ly.idx || ly.cur !== line || b2.textContent !== (cfg.translate && line.tr ? line.tr : '')) {
    const changed = ly.cur !== line;
    ly.idx = idx; ly.cur = line;
    if (changed && !bubble.hidden) { bubble.classList.add('fade'); requestAnimationFrame(() => { renderLine(line, next, live); bubble.classList.remove('fade'); }); }
    else renderLine(line, next, live);
    bubble.hidden = false;
  }
  for (const [s, w] of ly.spans) {
    const p = pos >= w.t + w.d ? 100 : pos <= w.t ? 0 : ((pos - w.t) / Math.max(0.01, w.d)) * 100;
    s.style.setProperty('--p', `${p.toFixed(1)}%`);
  }
  const c = cfg.chars.find((x) => x.id === cfg.bubbleChar) || cfg.chars[0];
  const v = views.get(c.id); if (!v) return;
  const r = v.img.getBoundingClientRect(), bw = bubble.offsetWidth;
  bubble.style.left = `${clamp(r.left + r.width / 2, bw / 2 + 8, innerWidth - bw / 2 - 8)}px`;
  bubble.style.top = `${Math.max(r.top - 12, bubble.offsetHeight + 14)}px`;
}

// ================= 沒歌詞時：本機即時聽寫 =================
const CHUNK = 6;   // 每 6 秒聽一段
const asr = { worker: null, busy: false, parts: [], n: 0, sr: 48000, start: 0, lines: [], delay: 8, status: '', fails: 0, files: {} };
const HALLU = /^\s*(you|thank you\.?|bye\.?|\.+)\s*$|(thank(s| you) for watching|subscribe|字幕(由|提供|製作|制作)|订阅|訂閱|點贊|点赞|amara\.org|请不吝|請不吝|字幕組|字幕组|MING PAO|Copyright|©)/i;
const asrWanted = () => cfg.asr && !ly.lines.length && !ly.loading && ly.none && media.playing && audio.ok && asr.fails < 3;

function asrWorker() {
  if (asr.worker) return asr.worker;
  asr.worker = new Worker('asr-worker.js', { type: 'module' });
  asr.worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      asr.files[m.file] = [m.loaded || 0, m.total || 0];
      const L = Object.values(asr.files).reduce((a, x) => a + x[0], 0), T = Object.values(asr.files).reduce((a, x) => a + x[1], 0);
      asr.status = T ? `第一次使用，下載辨識模型中 ${Math.round((L / T) * 100)}%（只要下載一次）` : '準備辨識模型中…';
    } else if (m.type === 'ready') { asr.status = '即時聽寫中（會比歌聲慢幾秒）'; }
    else if (m.type === 'result') { asr.busy = false; asr.fails = 0; asrResult(m.out, m.start, m.sent); }
    else if (m.type === 'error') {
      asr.busy = false; asr.fails++;
      asr.status = `即時聽寫出錯：${m.msg}`;
    }
  };
  asr.worker.onerror = () => { asr.busy = false; asr.fails++; asr.status = '即時聽寫沒辦法啟動'; };
  return asr.worker;
}

function asrFeed(data, sr) {
  if (!asrWanted()) { asr.parts = []; asr.n = 0; return; }
  if (!asr.n) asr.start = currentPos();
  asr.sr = sr; asr.parts.push(new Float32Array(data)); asr.n += data.length;
  if (asr.n < sr * CHUNK) return;
  const all = new Float32Array(asr.n); let o = 0;
  for (const p of asr.parts) { all.set(p, o); o += p.length; }
  const start = asr.start;
  asr.parts = []; asr.n = 0;
  if (asr.busy) return;           // 上一段還在辨識，這段先跳過
  // 降到 16kHz
  const ratio = sr / 16000, len = Math.floor(all.length / ratio), out = new Float32Array(len);
  let sum = 0;
  for (let i = 0; i < len; i++) { const a = i * ratio, j = Math.floor(a), f = a - j; out[i] = all[j] * (1 - f) + (all[j + 1] || 0) * f; sum += out[i] * out[i]; }
  if (Math.sqrt(sum / len) < 0.01) return;       // 幾乎沒聲音
  asr.busy = true;
  asrWorker().postMessage({ type: 'run', audio: out, start, sent: performance.now(), lang: asrLang() }, [out.buffer]);
}

function asrLang() {
  if (cfg.asrLang && cfg.asrLang !== 'auto') return cfg.asrLang;
  const t = media.p ? media.p.title + ' ' + (media.p.artist || '') : '';
  if (/[\u3040-\u30ff]/.test(t)) return 'ja';
  if (/[\uac00-\ud7af]/.test(t)) return 'ko';
  if (/[\u3400-\u9fff]/.test(t)) return 'zh';
  return 'en';
}
const needsTr = (s) => /[\u3040-\u30ff\uac00-\ud7af]/.test(s) || ((s.match(/[A-Za-z]/g) || []).length > (s.match(/[\u3400-\u9fff]/g) || []).length && (s.match(/[A-Za-z]/g) || []).length >= 4);

function asrResult(out, start, sent) {
  if (!out) return;
  const text = String(out.text || '').trim();
  const lag = (performance.now() - sent) / 1000 + CHUNK + 0.4;
  asr.delay = asr.delay * 0.6 + lag * 0.4;
  if (!text || text.length < 2 || HALLU.test(text) || /^[\s.。,，!！?？♪~～\-]+$/.test(text)) return;
  const prev = asr.lines[asr.lines.length - 1];
  if (prev && prev.text === text) return;
  const chunks = Array.isArray(out.chunks) ? out.chunks.filter((c) => c && c.text && c.text.trim()) : [];
  const shift = start + asr.delay;
  let words = chunks.map((c) => {
    const a = Math.min(CHUNK, Array.isArray(c.timestamp) ? c.timestamp[0] ?? 0 : 0), b = Math.min(CHUNK + 0.5, Array.isArray(c.timestamp) ? c.timestamp[1] ?? a + 0.3 : a + 0.3);
    return { t: shift + a, d: Math.max(0.08, b - a), w: c.text };
  });
  let t0 = words.length ? words[0].t : shift;
  // 不要跟上一句重疊
  if (prev) { const pe = prev._end || prev.t + 2; if (t0 < pe) { const k = pe - t0 + 0.05; words = words.map((w) => ({ ...w, t: w.t + k })); t0 += k; } }
  const line = { t: t0, text: words.length ? words.map((w) => w.w).join('').trim() : text, words: words.length ? words : null };
  asr.lines.push(line);
  if (asr.lines.length > 30) asr.lines.splice(0, asr.lines.length - 30);
  if (cfg.translate && needsTr(line.text)) D.invoke('dancer:translate', [line.text]).then((r) => { if (Array.isArray(r) && r[0]) { line.tr = r[0]; if (ly.cur === line) ly.idx = -9; } });
}

// ================= 主迴圈 =================
let last = performance.now();
function frame(nowMs) {
  const dt = Math.min(0.1, (nowMs - last) / 1000); last = nowMs;
  const t = nowMs / 1000;
  analyze(dt, t);
  cfg.chars.forEach((c, i) => { const v = views.get(c.id); if (v) v.body.style.transform = motion(i, t); });
  updateBubble();
  if (++tick % 60 === 0) D.send('dancer:report', { audio: !!audio.ok, ly: statusText(), off: ly.offset });
  requestAnimationFrame(frame);
}

// 默默傳來的設定（含已經存到這台電腦的角色圖）
D.on('dancer:config', (c) => {
  if (!c) return;
  const keep = new Map(cfg.chars.map((x) => [x.id, x]));
  cfg = { ...cfg, ...c, chars: (c.chars || []).map((x) => { const o = keep.get(x.id); return { ...x, x: clamp(x.x ?? o?.x ?? innerWidth - 160, 20, innerWidth - 20), y: clamp(x.y ?? o?.y ?? innerHeight - 10, 60, innerHeight) }; }) };
  if (!cfg.chars.find((x) => x.id === cfg.bubbleChar)) cfg.bubbleChar = cfg.chars[0]?.id || null;
  ly.idx = -9;
  renderAllChars();
});
D.on('dancer:line-up', lineUp);
D.on('dancer:audio-retry', initAudio);
initAudio();
requestAnimationFrame(frame);
D.send('dancer:ready');
