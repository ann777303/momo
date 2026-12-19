// 默默：Unity 版的自動安裝與更新
// GitHub Actions 每次打包好 Unity 版，會放在 Releases 的「unity-build」（預先發行版，不會影響外殼自己的更新）。
// 外殼每 4 小時看一次有沒有新版：有就在背景下載、解壓縮好，等 Unity 版關掉時再換上去，所以不會打斷你。
const { net, shell, Notification } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const REPO = 'ann777303/momo';
const TAG = 'unity-build';
const ASSET = /^MomoUnity-Windows-(\d+)\.zip$/;
const EXE = 'MomoUnity.exe';

let root, appDir, busy = false, state = '', app = null, iconPath = '', onChange = () => {};

const readJSON = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const installed = () => (readJSON(path.join(root, 'version.json')) || {}).build || 0;
const pending = () => fs.existsSync(path.join(root, 'next', EXE)) ? ((readJSON(path.join(root, 'next.json')) || {}).build || 0) : 0;
const exePath = () => path.join(appDir, EXE);
const note = body => { if (Notification.isSupported()) new Notification({ title: '默默', body, icon: iconPath }).show(); };

function init(opts) {
  app = opts.app;
  iconPath = opts.icon || '';
  if (opts.onChange) onChange = opts.onChange;
  if (process.platform !== 'win32') return;
  root = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'MomoUnity');
  appDir = path.join(root, 'app');
  fs.mkdirSync(root, { recursive: true });
  setTimeout(check, 25000);
  setInterval(check, 4 * 3600e3);
  setInterval(apply, 60e3);
}

function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} }

function unityRunning() {
  return new Promise(resolve => {
    execFile('tasklist', ['/FI', `IMAGENAME eq ${EXE}`, '/NH'], { windowsHide: true }, (err, out) => resolve(!err && String(out).toLowerCase().includes(EXE.toLowerCase())));
  });
}

function unzip(zip, dest) {
  return new Promise((resolve, reject) => {
    const cmd = `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`;
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true }, err => err ? reject(err) : resolve());
  });
}

async function check(manual) {
  if (!root || busy) return;
  busy = true;
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/tags/${TAG}`, { headers: { 'User-Agent': 'momo-shell', Accept: 'application/vnd.github+json' } });
    if (!res.ok) { if (manual) note('還沒有 Unity 版可以下載（GitHub 還沒打包好）。'); return; }
    const rel = await res.json();
    let best = null;
    for (const a of rel.assets || []) { const m = ASSET.exec(a.name); if (m && (!best || +m[1] > best.build)) best = { build: +m[1], url: a.browser_download_url, size: a.size }; }
    if (!best) { if (manual) note('還沒有 Unity 版可以下載。'); return; }
    if (best.build <= Math.max(installed(), pending())) { if (manual) note(`Unity 版已經是最新的（第 ${installed()} 版）。`); return; }

    state = `正在下載 Unity 版第 ${best.build} 版…`;
    onChange();
    const dl = await net.fetch(best.url);
    if (!dl.ok) throw new Error('download ' + dl.status);
    const zip = path.join(root, 'download.zip');
    fs.writeFileSync(zip, Buffer.from(await dl.arrayBuffer()));
    const tmp = path.join(root, 'next-tmp');
    rm(tmp);
    await unzip(zip, tmp);
    rm(zip);
    if (!fs.existsSync(path.join(tmp, EXE))) throw new Error('壓縮檔裡沒有 ' + EXE);
    rm(path.join(root, 'next'));
    fs.renameSync(tmp, path.join(root, 'next'));
    fs.writeFileSync(path.join(root, 'next.json'), JSON.stringify({ build: best.build }));
    state = '';
    await apply();
  } catch (e) {
    state = '';
    if (manual) note('Unity 版下載失敗，等一下再試：' + (e && e.message || e));
  } finally {
    busy = false;
    onChange();
  }
}

// 有下載好的新版、而且 Unity 版沒在跑，就換上去
async function apply() {
  if (!root) return;
  const nb = pending();
  if (!nb || await unityRunning()) return;
  const first = !fs.existsSync(exePath());
  const old = path.join(root, 'app-old');
  try {
    rm(old);
    if (fs.existsSync(appDir)) fs.renameSync(appDir, old);
    fs.renameSync(path.join(root, 'next'), appDir);
    fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ build: nb, at: Date.now() }));
    rm(path.join(root, 'next.json'));
    rm(old);
  } catch (e) {
    // 換到一半失敗：把舊版放回去
    if (!fs.existsSync(appDir) && fs.existsSync(old)) { try { fs.renameSync(old, appDir); } catch {} }
    return;
  }
  onChange();
  if (first) {
    try { shell.writeShortcutLink(path.join(app.getPath('desktop'), '默默 Unity.lnk'), 'create', { target: exePath(), cwd: appDir, description: 'Unity 版默默' }); } catch {}
    note('Unity 版默默裝好了！桌面上多了「默默 Unity」捷徑，也可以從工作列圖示選單打開。');
  } else {
    note(`Unity 版默默更新到第 ${nb} 版了。`);
  }
}

function launch() {
  if (!root || !fs.existsSync(exePath())) { check(true); return false; }
  spawn(exePath(), [], { cwd: appDir, detached: true, stdio: 'ignore' }).unref();
  return true;
}

function menuItems() {
  if (!root) return [];
  const ib = installed(), nb = pending();
  return [
    { label: ib ? `打開 Unity 版默默（第 ${ib} 版）` : '下載 Unity 版默默', click: () => { if (!launch()) note('開始下載 Unity 版，好了會通知你。'); } },
    ...(state ? [{ label: state, enabled: false }] : []),
    ...(nb ? [{ label: `Unity 版第 ${nb} 版已下載，關掉 Unity 版就會換上`, enabled: false }] : []),
    { label: '檢查 Unity 版更新', click: () => check(true) },
  ];
}

module.exports = { init, check, launch, menuItems, pendingBuild: () => (root ? pending() : 0), installedBuild: () => (root ? installed() : 0) };
