// OC 跳舞：取代原本的「像素音響」
// 匯入的 OC 站在桌面上，跟著音樂跳舞，頭上冒出逐字歌詞泡泡（可以有中文翻譯）。
// 音樂來源：默默自己的影音視窗（最準），或瀏覽器裡播放的 YouTube／Bilibili（讀 Windows 的媒體資訊）。
// 節拍來自電腦正在播的聲音；沒有歌詞時可以用本機語音辨識即時聽寫。
const { app, BrowserWindow, ipcMain, screen, dialog, session, desktopCapturer, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const LY = require('./lyrics');

protocol.registerSchemesAsPrivileged([{ scheme: 'momo', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const ROOT = path.join(__dirname, '..');
const dir = () => path.join(app.getPath('userData'), 'dancer');
const charDir = () => path.join(dir(), 'chars');
const cfgFile = () => path.join(dir(), 'settings.json');
const trFile = () => path.join(dir(), 'translations.json');

let win = null, hooks = {}, smtcProc = null, stopped = false;
let momo = null, momoAt = 0, smtc = [], smtcAt = 0, cur = null, curKey = '', lyToken = 0;
let trCache = null;
const SIMP = /[们这说时对过还没让发现开关来会与为问门见长东车马鸟鱼龙爱国学习听语记读写话钱电视乐梦恋战场灵魂泪泣忆让给经边种从样难伤欢轻颗满飞云]/;

// ---------- 設定 ----------
function readJSON(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
function writeJSON(f, v) { try { fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); } catch {} }
const loadCfg = () => readJSON(cfgFile(), null);
let saveT;
function saveCfg(c) { clearTimeout(saveT); saveT = setTimeout(() => { const old = loadCfg() || {}; writeJSON(cfgFile(), { ...old, ...c, choices: old.choices, enabled: old.enabled }); }, 300); }
function enabled() { const c = loadCfg(); return !c || c.enabled !== false; }

// ---------- 視窗 ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };
function setupSession() {
  const ses = session.fromPartition('persist:dancer');
  if (ses.__momoDancer) return ses;
  ses.__momoDancer = true;
  ses.protocol.handle('momo', async (req) => {
    try {
      const u = new URL(req.url);
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      let file;
      if (rel.startsWith('chars/')) file = path.join(charDir(), path.basename(rel));
      else if (rel.startsWith('dancer/') || rel.startsWith('vendor/')) file = path.join(ROOT, rel);
      if (!file || !path.resolve(file).startsWith(path.resolve(rel.startsWith('chars/') ? charDir() : ROOT))) return new Response('no', { status: 403 });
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
  const wa = screen.getPrimaryDisplay().workArea;
  win = new BrowserWindow({
    ...wa, transparent: true, frame: false, resizable: false, movable: false, skipTaskbar: true, hasShadow: false,
    alwaysOnTop: true, show: false, focusable: true, backgroundColor: '#00000000', title: '默默 OC 跳舞',
    webPreferences: { partition: 'persist:dancer', preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadURL('momo://app/dancer/index.html');
  win.once('ready-to-show', () => win.showInactive());
  win.webContents.on('did-finish-load', () => { curKey = ''; pushMedia(true); });
  win.on('closed', () => { win = null; });
}
function destroy() { if (win && !win.isDestroyed()) win.destroy(); win = null; }
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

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
  smtcProc.stdout.on('data', (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/^\ufeff/, '').trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try {
        const d = JSON.parse(line);
        if (d.error) { smtc = []; continue; }
        const off = Date.now() - (d.now || Date.now());
        // 默默自己的影音視窗也可能出現在這裡，排除掉
        smtc = (d.sessions || []).filter((s) => s.title && !/momo|默默|pet-room|petroom|electron/i.test(s.app)).map((s) => ({ ...s, updated: s.updated > 0 ? s.updated + off : 0 }));
        smtcAt = Date.now();
        pushMedia();
      } catch {}
    }
  });
  smtcProc.on('exit', () => { smtcProc = null; if (!stopped) setTimeout(startSmtc, 5000); });
}

function smtcCtl(appId, act) {
  if (process.platform !== 'win32') return;
  const f = path.join(dir(), 'smtc-ctl.ps1');
  try { fs.writeFileSync(f, '\ufeff' + fs.readFileSync(path.join(__dirname, 'smtc-ctl.ps1'), 'utf8'), 'utf8'); } catch { return; }
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f, '-App', appId || '', '-Act', act], { windowsHide: true }, () => {});
}

const appName = (id) => /chrome/i.test(id) ? 'Chrome' : /msedge/i.test(id) ? 'Edge' : /firefox|308046B0AF4A39CB/i.test(id) ? 'Firefox' : /opera/i.test(id) ? 'Opera' : /brave/i.test(id) ? 'Brave' : /spotify/i.test(id) ? 'Spotify' : (String(id || '').replace(/\.exe$/i, '').split(/[\\!]/).pop() || '播放器');

// ---------- 選出現在在播的那一首 ----------
function pick() {
  const now = Date.now();
  const m = momo && momo.title && now - momoAt < 5000 ? momo : null;
  const ss = now - smtcAt < 6000 ? smtc : [];
  const sp = ss.find((s) => s.status === 'Playing');
  if (m && !m.paused) return fromMomo(m);
  if (sp) return fromSmtc(sp);
  if (m) return fromMomo(m);
  if (ss[0]) return fromSmtc(ss[0]);
  return null;
}
function fromMomo(m) {
  return { kind: 'momo', key: 'momo|' + m.title + '|' + (m.artist || ''), title: m.title, artist: m.artist || '', cur: m.cur || 0, at: momoAt, dur: m.dur || 0, paused: !!m.paused, site: m.site, thumb: m.thumbData || '', liked: m.liked, mode: m.mode, from: '默默影音' };
}
function fromSmtc(s) {
  const playing = s.status === 'Playing';
  let pos = s.pos || 0, at = s.updated || 0;
  if (!at) at = Date.now();
  return { kind: 'smtc', key: s.app + '|' + s.title + '|' + (s.artist || ''), app: s.app, title: s.title, artist: s.artist || '', cur: pos, at, dur: s.dur || 0, paused: !playing, from: appName(s.app) };
}

function pushMedia(force) {
  const p = pick();
  cur = p;
  send('dancer:media', p ? { ...p, at: p.at, now: Date.now() } : null);
  const key = p ? p.key : '';
  if (key !== curKey || force) {
    curKey = key;
    if (p) loadLyrics(p);
    else send('dancer:lyrics', { key: '', lines: [], none: true, label: '' });
  }
}

// ---------- 歌詞 ----------
function trLoad() { if (!trCache) trCache = readJSON(trFile(), {}); return trCache; }
function trSave() { const k = Object.keys(trCache); if (k.length > 300) for (const x of k.slice(0, k.length - 300)) delete trCache[x]; writeJSON(trFile(), trCache); }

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
  const c = loadCfg() || {};
  if (c.translate === false || !res.lines.length) return;
  const hasTr = res.lines.some((l) => l.tr);
  // 網易雲的翻譯是簡體：請默默的 Claude 轉成繁體
  if (hasTr) {
    if (!SIMP.test(res.lines.map((l) => l.tr || '').join(''))) return;
    const cache = trLoad(), ck = key + '|t|' + res.label;
    let tr = cache[ck];
    if (!tr) { const idx = res.lines.map((l, i) => (l.tr ? i : -1)).filter((i) => i >= 0); const conv = await translate(idx.map((i) => res.lines[i].tr)); if (!conv) return; tr = res.lines.map((l) => l.tr || ''); idx.forEach((i, k) => { tr[i] = conv[k]; }); cache[ck] = tr; trSave(); }
    if (key === curKey) send('dancer:tr', { key, tr });
    return;
  }
  if (!LY.needsTranslation(res.lines)) return;
  const cache = trLoad();
  const ck = key + '|' + res.label;
  let tr = cache[ck];
  if (!tr) {
    send('dancer:status', '翻譯歌詞中…');
    tr = await translate(res.lines.map((l) => l.text));
    if (!tr) { send('dancer:status', '翻譯要等默默連上網路、登入後才能用'); return; }
    cache[ck] = tr; trSave();
  }
  if (key === curKey) send('dancer:tr', { key, tr });
}

async function loadLyrics(p) {
  const token = ++lyToken, key = p.key;
  send('dancer:lyrics', { key, lines: [], loading: true, label: '' });
  const c = loadCfg() || {};
  const saved = (c.choices || {})[key];
  let res = null;
  try {
    if (saved && saved.lrcText) { const lines = LY.parseLrc(saved.lrcText); res = { lines, word: lines.some((l) => l.words), label: '本機 .lrc 檔', synced: true }; }
    else if (saved && saved.item) { const r = await LY.fetchItem(saved.item); res = { ...r, label: `${saved.item.title}（你選的）`, synced: true }; }
    else res = await LY.auto(p, hooks.media);
  } catch { res = null; }
  if (token !== lyToken) return;
  const offset = saved && saved.offset || 0;
  if (!res || !res.lines.length) { send('dancer:lyrics', { key, lines: [], none: true, label: '', offset }); return; }
  send('dancer:lyrics', { key, lines: res.lines, word: res.word, label: res.label, synced: res.synced !== false, offset });
  addTranslation(key, res);
}

// ---------- IPC ----------
function wire() {
  const on = (ch, f) => ipcMain.on(ch, (e, d) => { if (win && e.sender === win.webContents) f(d); });
  const handle = (ch, f) => ipcMain.handle(ch, (e, ...a) => (win && e.sender === win.webContents ? f(...a) : null));
  on('dancer:ignore', (v) => { if (!win) return; win.setIgnoreMouseEvents(!!v, { forward: true }); if (!v) win.focus(); });
  handle('dancer:get-config', () => loadCfg());
  on('dancer:save-config', (c) => saveCfg(c));
  on('dancer:hide', () => { const c = loadCfg() || {}; c.enabled = false; writeJSON(cfgFile(), c); destroy(); hooks.onToggle && hooks.onToggle(false); });
  handle('dancer:import', async () => {
    win.setIgnoreMouseEvents(false);
    const r = await dialog.showOpenDialog(win, { title: '選擇 OC 圖片（建議去背 PNG）', properties: ['openFile', 'multiSelections'], filters: [{ name: '圖片', extensions: ['png', 'webp', 'gif', 'jpg', 'jpeg'] }] });
    if (r.canceled) return [];
    fs.mkdirSync(charDir(), { recursive: true });
    return r.filePaths.map((src) => {
      const ext = path.extname(src).toLowerCase(), name = path.basename(src, path.extname(src));
      const file = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`;
      fs.copyFileSync(src, path.join(charDir(), file));
      return { name, file, url: `momo://app/chars/${file}` };
    });
  });
  on('dancer:delete-char', (file) => { try { if (file && !file.includes('/') && !file.includes('\\')) fs.unlinkSync(path.join(charDir(), file)); } catch {} });
  handle('dancer:open-lrc', async () => {
    win.setIgnoreMouseEvents(false);
    const r = await dialog.showOpenDialog(win, { title: '選擇歌詞檔 (.lrc)', properties: ['openFile'], filters: [{ name: 'LRC 歌詞', extensions: ['lrc', 'txt'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return fs.readFileSync(r.filePaths[0], 'utf8');
  });
  handle('dancer:search', (q) => LY.search(q));
  handle('dancer:pick', async (item) => {
    const r = await LY.fetchItem(item);
    const res = { ...r, label: `${item.title}（${LY.SRC[item.source]}）`, synced: true };
    if (curKey) { const c = loadCfg() || {}; c.choices = c.choices || {}; c.choices[curKey] = { item: { ...item, lrc: undefined }, offset: (c.choices[curKey] || {}).offset || 0 }; writeJSON(cfgFile(), c); }
    addTranslation(curKey, res);
    return { key: curKey, lines: res.lines, word: res.word, label: res.label, synced: true };
  });
  handle('dancer:lrc-text', (text) => {
    const lines = LY.parseLrc(text);
    if (curKey) { const c = loadCfg() || {}; c.choices = c.choices || {}; c.choices[curKey] = { lrcText: text, offset: 0 }; writeJSON(cfgFile(), c); }
    return { key: curKey, lines, word: lines.some((l) => l.words), label: '本機 .lrc 檔', synced: true };
  });
  on('dancer:offset', (v) => { if (!curKey) return; const c = loadCfg() || {}; c.choices = c.choices || {}; c.choices[curKey] = { ...(c.choices[curKey] || {}), offset: +v || 0 }; writeJSON(cfgFile(), c); });
  handle('dancer:translate', (texts) => translate(Array.isArray(texts) ? texts.slice(0, 5) : []));
  on('dancer:op', async (op) => {
    const p = cur;
    if (op === 'tv' || op === 'browse') { hooks.media.op(hooks.media.isOpen() ? { op: 'mode', mode: op } : { op: 'open', site: 'ytm', mode: op }); return; }
    if (op === 'open') { hooks.media.op({ op: 'open', site: 'ytm' }); return; }
    if (!p) return;
    if (p.kind === 'momo') { const r = await hooks.media.op({ op }).catch(() => null); if (r && r.err) send('dancer:status', r.err); }
    else if (op !== 'like') smtcCtl(p.app, op);
  });
}

// ---------- 對外 ----------
function init(h) { hooks = h || {}; wire(); }
function start() {
  stopped = false;
  if (enabled()) create();
  startSmtc();
  setInterval(() => pushMedia(), 2000);
  screen.on('display-metrics-changed', () => { if (win && !win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().workArea); });
}
function stop() { stopped = true; try { smtcProc && smtcProc.kill(); } catch {} smtcProc = null; destroy(); }
// main.js 每 0.9 秒把默默影音視窗的狀態丟進來
function feed(s) {
  if (!s || !s.title) { if (momo) { momo = null; pushMedia(); } return; }
  const prev = momo && momo.thumbData;
  momo = { ...s, thumbData: s.thumbData || prev || '' };
  momoAt = Date.now();
  pushMedia();
}
function setEnabled(on) {
  const c = loadCfg() || {}; c.enabled = !!on; writeJSON(cfgFile(), c);
  if (on) create(); else destroy();
}
function openPanel() { if (!enabled()) setEnabled(true); create(); if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => send('dancer:open-panel')); else send('dancer:open-panel'); }
function lineUp() { send('dancer:line-up'); }

module.exports = { init, start, stop, feed, setEnabled, enabled, openPanel, lineUp };
