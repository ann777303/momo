// 節奏：默默裡的一個功能（取代原本的像素音響）
// 設定和角色圖存在默默的資料裡（默默的「節奏」分頁），外殼只負責：
//   1. 開一個透明視窗，讓選好的角色站在桌面上跟著音樂跳、冒出逐字歌詞泡泡
//   2. 找歌詞、翻譯（交給默默的 Claude）、抓聲音、讀瀏覽器在播什麼
// 網頁透過影音的指令佇列（op 以 dance: 開頭）叫外殼做事，外殼用 dstate() 回報狀態。
const { app, BrowserWindow, ipcMain, screen, session, desktopCapturer, protocol, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const LY = require('./lyrics');

protocol.registerSchemesAsPrivileged([{ scheme: 'momo', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const ROOT = path.join(__dirname, '..');
const dir = () => path.join(app.getPath('userData'), 'dancer');
const charDir = () => path.join(dir(), 'chars');
const F = { web: () => path.join(dir(), 'web.json'), pos: () => path.join(dir(), 'positions.json'), choices: () => path.join(dir(), 'lyrics.json'), tr: () => path.join(dir(), 'translations.json') };

let win = null, ready = false, hooks = {}, smtcProc = null, smtcErr = '', stopped = false;
let momo = null, momoAt = 0, smtc = [], smtcAt = 0, held = null, cur = null, curKey = '', lyToken = 0, lyInfo = { off: 0 };
let web = null, webSig = '', report = { audio: true, ly: '', off: 0 }, trCache = null, imgBusy = false, imgAt = 0;
const SIMP = /[们这说时对过还没让发现开关来会与为问门见长东车马鸟鱼龙爱国学习听语记读写话钱电视乐梦恋战场灵魂泪忆给经边种从样难伤欢轻颗满飞云]/;

function readJSON(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
function writeJSON(f, v) { try { fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); } catch {} }
const send = (ch, d) => { if (win && !win.isDestroyed() && ready) win.webContents.send(ch, d); };

// ---------- 視窗 ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
function setupSession() {
  const ses = session.fromPartition('persist:dancer');
  if (ses.__momoDancer) return ses;
  ses.__momoDancer = true;
  ses.protocol.handle('momo', async (req) => {
    try {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
      const isChar = rel.startsWith('chars/');
      const base = isChar ? charDir() : ROOT;
      const file = isChar ? path.join(charDir(), path.basename(rel)) : path.join(ROOT, rel);
      if (!isChar && !rel.startsWith('dancer/') && !rel.startsWith('vendor/')) return new Response('no', { status: 403 });
      if (!path.resolve(file).startsWith(path.resolve(base))) return new Response('no', { status: 403 });
      const buf = await fs.promises.readFile(file);
      return new Response(buf, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch { return new Response('not found', { status: 404 }); }
  });
  // 抓系統聲音：getDisplayMedia 時直接給整個螢幕＋系統聲音，不跳選擇視窗
  ses.setDisplayMediaRequestHandler((req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb({ video: s[0], audio: 'loopback' })).catch(() => cb({}));
  });
  return ses;
}
function create() {
  if (win && !win.isDestroyed()) return;
  setupSession();
  ready = false;
  win = new BrowserWindow({
    ...screen.getPrimaryDisplay().workArea, transparent: true, frame: false, resizable: false, movable: false, skipTaskbar: true, hasShadow: false,
    alwaysOnTop: true, show: false, focusable: false, backgroundColor: '#00000000', title: '默默 節奏',
    webPreferences: { partition: 'persist:dancer', preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadURL('momo://app/dancer/index.html');
  win.once('ready-to-show', () => win && win.showInactive());
  win.on('closed', () => { win = null; ready = false; });
  win.webContents.on('render-process-gone', () => { destroy(); });   // 當掉就收掉，下一次讀設定時會重開
}
function destroy() { const w = win; win = null; ready = false; if (w && !w.isDestroyed()) w.destroy(); report = { audio: true, ly: '', off: 0 }; }

// ---------- 設定：來自默默網頁 ----------
const on = () => !web || web.cfg.on !== false;
const safe = (id) => String(id).replace(/[^\w-]/g, '_').slice(0, 40);
const fileOf = (c) => `${safe(c.id)}_${crypto.createHash('md5').update(String(c.k)).digest('hex').slice(0, 10)}`;
function findFile(c) {
  const stem = fileOf(c);
  try { return fs.readdirSync(charDir()).find((f) => f.startsWith(stem + '.')) || null; } catch { return null; }
}
async function cacheImages() {
  if (imgBusy || !web || !hooks.bridge) return;
  imgBusy = true; imgAt = Date.now();
  try {
    fs.mkdirSync(charDir(), { recursive: true });
    let changed = false;
    for (const c of [...web.chars]) {
      if (findFile(c)) continue;
      const data = await hooks.bridge(`danceImg?.(${JSON.stringify(c.id)})`).catch(() => null);
      const m = typeof data === 'string' && data.match(/^data:image\/([\w+]+)[^,]*;base64,(.*)$/);
      if (!m) continue;
      const ext = { jpeg: 'jpg', 'svg+xml': 'svg' }[m[1]] || m[1];
      const stem = fileOf(c);
      for (const f of fs.readdirSync(charDir())) if (f.startsWith(safe(c.id) + '_') && !f.startsWith(stem)) { try { fs.unlinkSync(path.join(charDir(), f)); } catch {} }
      fs.writeFileSync(path.join(charDir(), `${stem}.${ext}`), Buffer.from(m[2], 'base64'));
      changed = true;
    }
    if (changed) pushConfig();
  } finally { imgBusy = false; }
}
function pushConfig() {
  if (!web) return;
  const pos = readJSON(F.pos(), {});
  const c = web.cfg;
  const chars = web.chars.map((x) => { const f = findFile(x); return f ? { id: x.id, name: x.name, size: x.size, flip: x.flip, url: `momo://app/chars/${f}`, ...(pos[x.id] || {}) } : null; }).filter(Boolean);
  send('dancer:config', { chars, mode: c.mode, amp: c.amp, sync: c.sync, move: c.move, showBubble: c.bubble, bubbleChar: c.bubbleChar, karaoke: c.karaoke, translate: c.tr, asr: c.asr, asrLang: c.asrLang });
}
// main.js 每 1.5 秒把網頁的設定丟進來
function setConfig(d) {
  if (!d || !d.cfg || !Array.isArray(d.chars)) return;
  const sig = JSON.stringify(d);
  // 網頁剛打開、雲端資料還沒到的那幾秒，角色清單是空的；不能拿空的蓋掉上次存的
  if (d.ready === false && !d.chars.length && web && web.chars.length) return;
  const same = sig === webSig;
  if (!same) { webSig = sig; web = d; writeJSON(F.web(), d); }
  if (!on() || !d.chars.length) { destroy(); return; }   // 沒有角色就不要開整個螢幕大小的透明視窗
  if (!win) create(); else if (!same) pushConfig();
  // 圖還沒抓齊（網頁還在載圖、雲端慢）就每 5 秒再試，抓到為止
  if (!same || (d.chars.some((c) => !findFile(c)) && Date.now() - imgAt > 5000)) cacheImages();
}

// ---------- Windows 媒體資訊（外部瀏覽器） ----------
function startSmtc() {
  if (process.platform !== 'win32' || stopped || smtcProc) return;
  try {
    const out = path.join(dir(), 'smtc.ps1');
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(out, '\ufeff' + fs.readFileSync(path.join(__dirname, 'smtc.ps1'), 'utf8'), 'utf8');
    smtcProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', out], { windowsHide: true });
  } catch { smtcProc = null; return; }
  let buf = '';
  smtcProc.stdout.setEncoding('utf8');
  smtcProc.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/^\ufeff/, '').trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try {
        const d = JSON.parse(line);
        if (d.error) { smtc = []; smtcErr = d.error; continue; }
        const off = Date.now() - (d.now || Date.now());
        smtcErr = '';
        smtc = (d.sessions || []).filter((s) => s.title && !/momo|默默|pet-room|petroom|electron/i.test(s.app)).map((s) => ({ ...s, updated: s.updated > 0 ? s.updated + off : 0 }));
        smtcAt = Date.now();
        checkSeek();
        pushMedia();
      } catch {}
    }
  });
  smtcProc.on('error', () => { smtcErr = 'powershell'; });
  smtcProc.on('exit', () => { smtcProc = null; if (!stopped) setTimeout(startSmtc, 5000); });
}
function smtcCtl(appId, act, t) {   // 寫一張小紙條給正在跑的 smtc.ps1，約 0.2 秒內執行，不用每次重開 PowerShell
  if (process.platform !== 'win32') return;
  const f = path.join(dir(), 'smtc-ctl.json');
  try { fs.writeFileSync(f + '.tmp', JSON.stringify({ app: appId || '', act, t })); fs.renameSync(f + '.tmp', f); } catch {}
}
const appName = (id) => /chrome/i.test(id) ? 'Chrome' : /msedge/i.test(id) ? 'Edge' : /firefox|308046B0AF4A39CB/i.test(id) ? 'Firefox' : /opera/i.test(id) ? 'Opera' : /brave/i.test(id) ? 'Brave' : /spotify/i.test(id) ? 'Spotify' : (String(id || '').replace(/\.exe$/i, '').split(/[\\!]/).pop() || '播放器');

// ---------- 拖進度條 ----------
// 播放器收到指令後要一下子才會報新的時間。這段空檔先用拖到的位置（held），進度和歌詞才不會彈回去；
// 報回來的時間比較靠近拖到的位置就算成功，4 秒內都沒動就是那個播放器不給調。
const nowPos = (x, pos, at) => pos + ((x.status ? x.status === 'Playing' : !x.paused) ? Math.max(0, (Date.now() - at) / 1000) * (x.rate > 0 ? x.rate : 1) : 0);
const isHeld = (s) => held && s.app === held.app && s.title === held.title;
const withSeek = (s) => (isHeld(s) ? { ...s, pos: held.t, updated: held.at } : s);
function endSeek(h, r) { if (held === h) held = null; clearTimeout(h.timer); h.done(r); }
function checkSeek() {
  const s = held && smtc.find(isHeld); if (!s) return;
  const got = nowPos(s, s.pos || 0, s.updated || Date.now());
  if (Math.abs(got - nowPos(s, held.t, held.at)) <= Math.abs(got - nowPos(s, held.from, held.at))) endSeek(held, { ok: true });
}
async function seek(p, t, title) {
  if (title && title !== p.title) return { err: '已經換成別首歌了' };
  if (!(p.dur > 0) || !Number.isFinite(t)) return { err: '這首歌沒有回報長度，不能拖進度' };
  t = Math.max(0.1, Math.min(p.dur - 0.5, t));   // 不用剛好 0：dancer/app.js 把 0 當成「播放器沒回報進度」
  if (p.kind === 'momo') {
    const r = await hooks.media.op({ op: 'seek', t });
    if (momo && momo.title === p.title) { momo = { ...momo, cur: t }; momoAt = Date.now(); pushMedia(); }
    return r;
  }
  if (held) endSeek(held, { ok: true });          // 又拖了一次，前一次不用等了
  return new Promise((done) => {
    const h = held = { app: p.app, title: p.title, t, from: nowPos(p, p.cur, p.at), at: Date.now(), done };
    h.timer = setTimeout(() => {                  // 拖到底時會直接跳下一首，那也算成功
      const gone = !smtc.some((s) => s.app === h.app && s.title === h.title);
      endSeek(h, gone ? { ok: true } : { err: '這個播放器不讓外面調進度，要到原本的網頁拖' }); pushMedia();
    }, 4000);
    smtcCtl(p.app, 'seek', t); pushMedia();
  });
}

// ---------- 選出現在在播的那一首 ----------
function pick() {
  const now = Date.now();
  const m = momo && momo.title && now - momoAt < 5000 ? momo : null;
  const ss = now - smtcAt < 6000 ? smtc.map(withSeek) : [];
  const sp = ss.find((s) => s.status === 'Playing');
  if (m && !m.paused) return fromMomo(m);
  if (sp) return fromSmtc(sp);
  if (m) return fromMomo(m);
  if (ss[0]) return fromSmtc(ss[0]);
  return null;
}
function fromMomo(m) {
  return { kind: 'momo', key: 'momo|' + m.title + '|' + (m.artist || ''), title: m.title, artist: m.artist || '', cur: m.cur || 0, at: momoAt, dur: m.dur || 0, paused: !!m.paused, site: m.site, liked: m.liked, from: '默默影音' };
}
function fromSmtc(s) {
  return { kind: 'smtc', key: s.app + '|' + s.title + '|' + (s.artist || ''), app: s.app, title: s.title, artist: s.artist || '', cur: s.pos || 0, at: s.updated || Date.now(), dur: s.dur || 0, rate: s.rate > 0 ? s.rate : 1, paused: s.status !== 'Playing', from: appName(s.app) };
}
function pushMedia(force) {
  const p = pick();
  cur = p;
  send('dancer:media', p);
  const key = p ? p.key : '';
  if (key !== curKey || force) {
    curKey = key;
    if (p) loadLyrics(p);
    else { lyInfo = { off: 0 }; send('dancer:lyrics', { key: '', lines: [], none: true, label: '' }); }
  }
}

// ---------- 歌詞 ----------
function trLoad() { if (!trCache) trCache = readJSON(F.tr(), {}); return trCache; }
function trSave() { const k = Object.keys(trCache); if (k.length > 300) for (const x of k.slice(0, k.length - 300)) delete trCache[x]; writeJSON(F.tr(), trCache); }
async function translate(texts) {
  if (!hooks.bridge || !texts.length) return null;
  const out = [];
  for (let i = 0; i < texts.length; i += 50) {
    const part = texts.slice(i, i + 50);
    const r = await hooks.bridge(`trans?.(${JSON.stringify(part)})`).catch(() => null);
    if (!Array.isArray(r) || r.length !== part.length) return null;
    out.push(...r.map((x) => String(x || '')));
  }
  return out;
}
async function addTranslation(key, res) {
  if ((web && web.cfg.tr === false) || !res.lines.length) return;
  const cache = trLoad();
  if (res.lines.some((l) => l.tr)) {           // 歌詞自己附的中文翻譯：已經在 lyrics.js 轉成繁體，這裡只是保險
    if (!SIMP.test(res.lines.map((l) => l.tr || '').join(''))) return;
    const ck = key + '|t|' + res.label;
    let tr = cache[ck];
    if (!tr) {
      const idx = res.lines.map((l, i) => (l.tr ? i : -1)).filter((i) => i >= 0);
      const conv = await translate(idx.map((i) => res.lines[i].tr));
      if (!conv) return;
      tr = res.lines.map((l) => l.tr || ''); idx.forEach((i, k) => { tr[i] = conv[k]; });
      cache[ck] = tr; trSave();
    }
    if (key === curKey) send('dancer:tr', { key, tr });
    return;
  }
  if (!LY.needsTranslation(res.lines)) return;
  const ck = key + '|' + res.label;
  let tr = cache[ck];
  if (!tr) {
    send('dancer:status', '翻譯歌詞中…');
    tr = await translate(res.lines.map((l) => l.text));
    if (!tr) { send('dancer:status', '翻譯失敗了，30 秒後再試一次'); setTimeout(() => { if (key === curKey) addTranslation(key, res); }, 30000); return; }
    cache[ck] = tr; trSave();
  }
  if (key === curKey) send('dancer:tr', { key, tr });
}
const choices = () => readJSON(F.choices(), {});
function setChoice(key, v) { const c = choices(); c[key] = { ...(c[key] || {}), ...v }; const k = Object.keys(c); if (k.length > 500) delete c[k[0]]; writeJSON(F.choices(), c); }
function sendLyrics(key, res, offset) {
  lyInfo = { off: offset || 0 };
  send('dancer:lyrics', { key, lines: res.lines, word: res.word, label: res.label, synced: res.synced !== false, offset: offset || 0 });
  addTranslation(key, res);
}
async function loadLyrics(p) {
  const token = ++lyToken, key = p.key;
  send('dancer:lyrics', { key, lines: [], loading: true, label: '' });
  const saved = choices()[key];
  let res = null;
  // 剛換歌時播放器常常還沒報出長度；等一下再找，才挑得到同一個版本的歌詞
  if (!saved) for (let i = 0; i < 5 && token === lyToken && cur && cur.key === key && !cur.dur; i++) await new Promise((r) => setTimeout(r, 500));
  if (token !== lyToken) return;
  if (cur && cur.key === key) p = cur;
  try {
    if (saved && saved.lrcText) { const lines = LY.parseLrc(saved.lrcText); res = { lines, word: lines.some((l) => l.words), label: '你的 .lrc 檔', synced: true }; }
    else if (saved && saved.item) { const r = await LY.fetchItem(saved.item); res = { ...r, label: `${saved.item.title}（你選的）`, synced: true }; }
    else res = await LY.auto(p, hooks.media);
  } catch { res = null; }
  if (token !== lyToken) return;
  const offset = (saved && saved.offset) || 0;
  if (!res || !res.lines.length) { lyInfo = { off: offset }; send('dancer:lyrics', { key, lines: [], none: true, label: '', offset }); return; }
  sendLyrics(key, res, offset);
}

// ---------- 網頁叫外殼做事（影音指令佇列裡 op 以 dance: 開頭的） ----------
async function rpc(it) {
  const op = String(it.op || '').slice(6);
  switch (op) {
    case 'search': return { list: (await LY.search(String(it.q || '').slice(0, 80))).map((x) => ({ ...x, lrc: undefined })) };
    case 'pick': {
      const item = it.item; if (!item || !item.id || !curKey) return { err: '現在沒有在播的歌' };
      const r = await LY.fetchItem(item);
      if (!r.lines.length) return { err: '這個版本沒有可以同步的歌詞，換一個試試' };
      const label = `${item.title}（${LY.SRC[item.source] || ''}）`;
      setChoice(curKey, { item: { source: item.source, id: item.id, title: item.title, artist: item.artist, duration: item.duration }, lrcText: undefined });
      ++lyToken; sendLyrics(curKey, { ...r, label, synced: true }, (choices()[curKey] || {}).offset || 0);
      return { ok: true, label };
    }
    case 'lrc': {
      if (!curKey) return { err: '現在沒有在播的歌' };
      const text = String(it.text || '').slice(0, 200000), lines = LY.parseLrc(text);
      if (!lines.length) return { err: '這個檔案裡沒有時間標記，不是 .lrc 歌詞' };
      setChoice(curKey, { lrcText: text, item: undefined });
      ++lyToken; sendLyrics(curKey, { lines, word: lines.some((l) => l.words), label: '你的 .lrc 檔', synced: true }, (choices()[curKey] || {}).offset || 0);
      return { ok: true };
    }
    case 'offset': {
      if (!curKey) return { err: '現在沒有在播的歌' };
      const v = Math.round(((lyInfo.off || 0) + (+it.d || 0)) * 10) / 10;
      lyInfo.off = v; setChoice(curKey, { offset: v }); send('dancer:offset', v);
      return { ok: true, offset: v };
    }
    case 'op': {
      const o = String(it.o || '');
      if (o === 'tv' || o === 'browse') return hooks.media.op(hooks.media.isOpen() ? { op: 'mode', mode: o } : { op: 'open', site: 'ytm', mode: o });
      const p = cur; if (!p) return { err: '現在沒有在播的歌' };
      if (o === 'seek') return seek(p, +it.t, String(it.title || ''));
      if (p.kind === 'momo') return hooks.media.op({ op: o });
      if (o === 'like') return { err: '瀏覽器裡的歌要在網頁上按讚' };
      smtcCtl(p.app, o); return { ok: true };
    }
    case 'lineup': if (!win) return { err: '桌面上還沒有角色' }; send('dancer:line-up'); return { ok: true };
    case 'audio': if (!win) return { err: '桌面上還沒有角色' }; send('dancer:audio-retry'); return { ok: true };
  }
  return { err: '不認得的指令' };
}
// 給網頁顯示的狀態
function state() {
  const p = cur;
  return {
    p: p ? { title: p.title, artist: p.artist, from: p.from, kind: p.kind, liked: p.liked, paused: p.paused, dur: Math.round(p.dur || 0), cur: Math.round(Math.min(p.dur || 1e9, p.cur + (p.paused ? 0 : Math.max(0, (Date.now() - p.at) / 1000)))) } : null,
    ly: win ? report.ly : '', off: lyInfo.off || 0, audio: !win || report.audio, silent: !!(win && report.silent), bpm: win ? report.bpm || 0 : 0, on: on(), win: !!win,
    wait: web ? web.chars.filter((c) => !findFile(c)).length : 0, smtc: smtcErr
  };
}

// ---------- IPC ----------
function wire() {
  const onIpc = (ch, f) => ipcMain.on(ch, (e, d) => { if (win && e.sender === win.webContents) f(d); });
  onIpc('dancer:ready', () => { ready = true; pushConfig(); pushMedia(true); });
  onIpc('dancer:ignore', (v) => { if (!win) return; win.setIgnoreMouseEvents(!!v, { forward: true }); });   // 不搶焦點：滑鼠經過角色時，正在打字的視窗不能被打斷
  onIpc('dancer:pos', (list) => { if (!Array.isArray(list)) return; const pos = readJSON(F.pos(), {}); for (const x of list) if (x && x.id) pos[x.id] = { x: +x.x || 0, y: +x.y || 0 }; writeJSON(F.pos(), pos); });
  onIpc('dancer:settings', () => hooks.openSettings && hooks.openSettings());
  onIpc('dancer:report', (r) => { if (r) report = { audio: !!r.audio, silent: !!r.silent, bpm: +r.bpm || 0, ly: String(r.ly || '').slice(0, 120), off: +r.off || 0 }; });
  ipcMain.handle('dancer:trad', (e, a) => (win && e.sender === win.webContents && Array.isArray(a) ? a.slice(0, 200).map((x) => LY.toTrad(String(x).slice(0, 200))) : null));
  ipcMain.handle('dancer:translate', (e, texts) => (win && e.sender === win.webContents ? translate(Array.isArray(texts) ? texts.slice(0, 5) : []) : null));
}

// ---------- 對外 ----------
function init(h) { hooks = h || {}; wire(); }
function start() {
  stopped = false;
  web = readJSON(F.web(), null);           // 上次的設定：默默網頁還沒連上（或離線）也能先跳
  if (web) webSig = JSON.stringify(web);
  if (on() && web && web.chars.length) create();
  startSmtc();
  setInterval(() => pushMedia(), 2000);
  screen.on('display-metrics-changed', () => { if (win && !win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().workArea); });
  try { powerMonitor.on('resume', () => setTimeout(() => send('dancer:audio-retry'), 3000)); } catch {}
}
function stop() { stopped = true; try { smtcProc && smtcProc.kill(); } catch {} smtcProc = null; destroy(); }
// main.js 每 0.9 秒把默默影音視窗的狀態丟進來
function feed(s) {
  if (!s || !s.title) { if (momo) { momo = null; pushMedia(); } return; }
  momo = s; momoAt = Date.now();
  pushMedia();
}
const isRpc = (it) => it && typeof it.op === 'string' && it.op.startsWith('dance:');

module.exports = { init, start, stop, feed, setConfig, rpc, isRpc, state };
