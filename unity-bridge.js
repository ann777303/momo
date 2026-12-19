// 默默：給 Unity 版用的本機連線
// Unity 版默默透過這裡，請背景的默默網頁處理 AI 聊天（用你登入的 Claude 帳號，不另外花 API 費用）。
// 只聽本機 127.0.0.1，而且每次都要帶密碼（存在 userData/unity-bridge.json，只有你電腦上的程式讀得到）。
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT_FIRST = 47321;
let server = null;
let info = null;

function start({ app, bridge, showApp, isOnline, unityUpdate }) {
  const token = crypto.randomBytes(24).toString('hex');
  const file = path.join(app.getPath('userData'), 'unity-bridge.json');
  let port = PORT_FIRST;

  server = http.createServer(async (req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(obj));
    };
    // 擋掉瀏覽器網頁偷偷打過來的請求：網頁一定會帶 Origin，Unity 不會
    if (req.headers.origin) return send(403, { err: 'forbidden' });
    if (req.headers.host !== `127.0.0.1:${port}`) return send(403, { err: 'forbidden' });
    if (req.headers['x-momo-token'] !== token) return send(401, { err: 'token' });

    const url = req.url.split('?')[0];
    try {
      if (req.method === 'GET' && url === '/status') {
        const s = await bridge('snap()');
        return send(200, { ok: true, online: isOnline(), ready: !!s, name: s ? s.name : '', hasTalk: !!(await bridge('talk?1:0')), unityUpdate: unityUpdate ? unityUpdate() : 0 });
      }
      if (req.method === 'POST' && url === '/show') {
        showApp();
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && url === '/talk') {
        const body = await readBody(req);
        const text = String((body && body.text) || '').trim().slice(0, 4000);
        if (!text) return send(400, { err: 'empty' });
        if (!isOnline()) return send(200, { err: 'offline', reply: '現在沒有網路，聊天要等連上網路才能用喔。' });
        if (!(await bridge('talk?1:0'))) return send(200, { err: 'notready', reply: '我還沒準備好…先打開主視窗登入 Claude 一下嘛。' });
        const r = await bridge(`talk(${JSON.stringify(text)})`);
        if (r && r.busy) return send(200, { err: 'busy', reply: '我還在想上一句，等我一下下。' });
        return send(200, { ok: true, reply: typeof r === 'string' ? r : (r && r.reply) || '' });
      }
      send(404, { err: 'notfound' });
    } catch (e) {
      send(500, { err: String(e && e.message || e) });
    }
  });

  server.on('error', e => {
    if (e.code === 'EADDRINUSE' && port < PORT_FIRST + 20) { port++; server.listen(port, '127.0.0.1'); }
  });
  server.on('listening', () => {
    info = { port, token, pid: process.pid, exe: process.execPath, v: 1 };
    try { fs.writeFileSync(file, JSON.stringify(info)); } catch {}
  });
  server.listen(port, '127.0.0.1');

  app.on('will-quit', () => {
    try { server.close(); } catch {}
    try { fs.unlinkSync(file); } catch {}
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 64 * 1024) { reject(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

module.exports = { start };
