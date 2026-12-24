// 節拍偵測測試：node scripts/test-beat.js
// 用程式合成幾種速度和風格的音樂，檢查 8 秒內有沒有跟上速度、拍點準不準
const { create } = require('../dancer/beat.js');
const SR = 48000;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function song(bpm, style, secs, gain = 1) {
  const a = new Float32Array(SR * secs), T = 60 / bpm;
  const hit = (t, f) => { const s = Math.round(t * SR); for (let i = 0; i < SR * 0.25 && s + i < a.length; i++) if (s + i >= 0) a[s + i] += f(i / SR); };
  const kick = (t, g = 0.7) => hit(t, (x) => g * Math.sin(2 * Math.PI * (50 * x + 30 * (1 - Math.exp(-x * 30)) / 10)) * Math.exp(-x * 14));
  const snare = (t, g = 0.35) => hit(t, (x) => g * rnd() * Math.exp(-x * 22));
  const hat = (t, g = 0.1) => hit(t, (x) => g * rnd() * Math.exp(-x * 80));
  const note = (t, f, g, d) => hit(t, (x) => g * Math.sin(2 * Math.PI * f * x) * Math.exp(-x * d));
  for (let b = 0; b * T < secs; b++) {
    const t = b * T + 0.13;
    if (style === 'pop') { b % 2 ? snare(t) : kick(t); hat(t); hat(t + T / 2); note(t, 110 * (1 + (b % 4) / 4), 0.2, 6); }
    if (style === 'edm') { kick(t, 0.9); hat(t + T / 2, 0.2); note(t + T / 2, 55, 0.4, 10); }
    if (style === 'ballad') { note(t, [262, 330, 392, 330][b % 4], 0.3, 4); note(t, 131, 0.2, 3); if (b % 4 === 2) snare(t, 0.12); }
    if (style === 'rock') { b % 2 ? snare(t, 0.5) : kick(t); if (b % 4 === 2) kick(t + T / 2, 0.6); hat(t, 0.2); hat(t + T / 2, 0.2); }
  }
  for (let i = 0; i < a.length; i++) a[i] = (a[i] + 0.06 * Math.sin(2 * Math.PI * 196 * i / SR) * (1 + 0.3 * Math.sin(i / SR * 3)) + 0.01 * rnd()) * gain;
  return a;
}
let bad = 0;
const cases = [[72, 'ballad'], [84, 'pop'], [96, 'rock'], [110, 'pop'], [120, 'edm'], [128, 'edm'], [140, 'pop'], [150, 'rock'], [174, 'edm'], [110, 'pop', 0.03], [128, 'edm', 0.02]];
for (const [bpm, style, gain = 1] of cases) {
  const a = song(bpm, style, 24, gain), B = create(SR), T = 60 / bpm; let err = [], n = 0;
  for (let i = 0; i + 2048 <= a.length; i += 2048) {
    B.push(a.subarray(i, i + 2048));
    const t = (i + 2048) / SR; if (t < 10) continue;
    const mult = B.period < T * 0.7 ? 0.5 : B.period > T * 1.4 ? 2 : 1, P = T * mult;
    let e = ((t - 0.13) / P) % 1 - (B.phase % 1); e -= Math.round(e); err.push(Math.abs(e) * P); n++;
  }
  const got = 60 / B.period, ratio = got / bpm, oct = [0.5, 1, 2].find((k) => Math.abs(ratio / k - 1) < 0.02);
  err.sort((x, y) => x - y); const e90 = err[Math.floor(n * 0.9)] * 1000;
  const ok = !!oct && e90 < 60; if (!ok) bad++;
  console.log(`${ok ? '通過' : '失敗'}  ${String(bpm).padStart(3)} BPM ${style.padEnd(6)} 音量 ${gain}  → ${got.toFixed(1)} BPM${oct && oct !== 1 ? `（${oct} 倍）` : ''}，拍點誤差 ${e90.toFixed(0)} ms，信心 ${B.conf.toFixed(2)}`);
}
// 安靜時不能亂動
{ const B = create(SR); B.push(new Float32Array(SR * 5)); if (B.level > 0.01 || B.locked) { bad++; console.log('失敗  安靜時還在動'); } else console.log('通過  安靜時不動'); }
module.exports = { song, SR };
if (require.main === module) process.exit(bad ? 1 : 0);
