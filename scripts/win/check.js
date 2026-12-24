// 在 Windows 上實際檢查「節奏」：抓得到系統聲音嗎、讀得到瀏覽器在播什麼嗎、控制得了嗎
// 用法：npx electron scripts/win/check.js（GitHub Actions 的「節奏 Windows 測試」會自動跑）
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');
const ud = path.join(os.tmpdir(), 'momo-check 默默'); fs.rmSync(ud, { recursive: true, force: true }); app.setPath('userData', ud);
const D = require('../../dancer/dancer.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let bad = 0; const say = (ok, t, x) => { if (ok === false) bad++; console.log(`${ok === false ? 'FAIL' : ok ? 'PASS' : 'INFO'} ${t} ${x === undefined ? '' : JSON.stringify(x)}`); };
process.on('uncaughtException', (e) => { console.log('FAIL uncaught', e.stack); app.exit(1); });
app.on('window-all-closed', () => {});
let page = {};   // 測試頁每 0.2 秒回報瀏覽器真正播到哪
require('http').createServer((q, r) => { r.setHeader('access-control-allow-origin', '*'); const u = new URL(q.url, 'http://x'); if (u.pathname === '/r') page = { t: +u.searchParams.get('t'), paused: u.searchParams.get('p') === '1' }; r.end(JSON.stringify(page)); }).listen(8799, '127.0.0.1');
app.whenReady().then(async () => {
  let opened = 0;
  D.init({ media: { op: async () => ({}), isOpen: () => false }, bridge: async (e) => (e.startsWith('danceImg') ? 'data:image/png;base64,' + png : null), openSettings() { opened++; } });
  D.start();
  D.setConfig({ v: 2, ready: true, cfg: { on: true, mode: 'groove', amp: 1, sync: false, move: 'single', bubble: true, bubbleChar: '', karaoke: true, tr: false, asr: false, asrLang: 'auto' }, chars: [{ id: 'c-1', name: '測試', size: 200, flip: false, k: '1:a' }] });
  let s; for (let i = 0; i < 40; i++) { await sleep(1000); s = D.state(); if (s.p && s.p.title) break; }
  say(!!(s.p && s.p.title === '夜のテスト 測試歌'), '讀到瀏覽器播的歌（中文、日文不能變亂碼）', s.p);
  const w = BrowserWindow.getAllWindows()[0]; say(!!w, '角色視窗有開');
  await sleep(14000);
  let peak = 0; for (let i = 0; i < 20; i++) { peak = Math.max(peak, await w.webContents.executeJavaScript('(audio.beat&&audio.beat.rms)||0')); await sleep(60); }   // 量一秒多：只量一瞬間會剛好量到兩拍中間的空白
  const a = await w.webContents.executeJavaScript('({state:audio.state,rms:audio.beat&&audio.beat.rms,bpm:audio.beat&&60/audio.beat.period,locked:audio.beat&&audio.beat.locked,level:A.level,chars:document.querySelectorAll(".char").length})');
  say(a.chars === 1, '角色在畫面上', a.chars); say(process.env.HAS_AUDIO === '1' ? a.state === 'ok' && peak > 0 : null, '抓系統聲音', { ...a, peak });
  if (process.env.HAS_AUDIO === '1') say(a.locked && Math.abs(a.bpm - 120) < 3, '節拍（測試音樂是 120 BPM）', a.bpm);
  if (s.p) {   // 拖進度條：播放中拖、往回拖、暫停時拖；要看瀏覽器真的跳過去，不是只有默默自己以為
    const real = async () => (await fetch('http://127.0.0.1:8799/t')).json();
    const go = async (t, name) => {
      const t0 = Date.now(), r = await D.rpc({ op: 'dance:op', o: 'seek', t, title: s.p.title }), ms = Date.now() - t0;
      await sleep(1200); const b = await real(), want = t + (b.paused ? 0 : (Date.now() - t0) / 1000), st = D.state().p;
      say(!!r.ok && Math.abs(b.t - want) < 2.5 && Math.abs(st.cur - want) < 3, name, { r, ms, 瀏覽器: b.t, 默默: st.cur, 應該: +want.toFixed(1) });
    };
    await go(90, '播放中往後拖到 1:30'); await go(20, '往回拖到 0:20'); await go(0, '拖到最前面');
    say((await D.rpc({ op: 'dance:op', o: 'seek', t: 5, title: '別首歌' })).err === '已經換成別首歌了', '換歌後的舊指令不會亂跳');
    await D.rpc({ op: 'dance:op', o: 'toggle' }); await sleep(2500); await go(60, '暫停時拖到 1:00'); await D.rpc({ op: 'dance:op', o: 'toggle' }); await sleep(2500);
  }
  if (s.p) {
    await D.rpc({ op: 'dance:op', o: 'toggle' }); const t0 = Date.now(); let ok = false;
    while (Date.now() - t0 < 6000) { await sleep(100); if (D.state().p && D.state().p.paused) { ok = true; break; } }
    say(ok, '從默默按暫停，瀏覽器真的停', `${Date.now() - t0}ms`);
  }
  D.stop(); console.log(bad ? 'RESULT FAIL' : 'RESULT PASS'); app.exit(bad ? 1 : 0);
});
