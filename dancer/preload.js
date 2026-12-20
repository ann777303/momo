// OC 跳舞視窗只能用 dancer: 開頭的頻道
const { contextBridge, ipcRenderer } = require('electron');
const ok = (ch) => typeof ch === 'string' && /^dancer:[a-z-]+$/.test(ch);
contextBridge.exposeInMainWorld('dancer', {
  send: (ch, d) => { if (ok(ch)) ipcRenderer.send(ch, d); },
  invoke: (ch, ...a) => (ok(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.resolve(null)),
  on: (ch, f) => { if (ok(ch)) ipcRenderer.on(ch, (_e, d) => f(d)); }
});
