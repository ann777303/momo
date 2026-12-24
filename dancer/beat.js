// 節拍偵測：吃聲音樣本，算出速度（每拍幾秒）和現在在一拍裡的哪個位置。
// 固定每 10 毫秒算一次，所以不受螢幕更新率（60／144Hz）影響。只做計算、不碰畫面，scripts/test-beat.js 可以直接測。
(function (root) {
  'use strict';
  const HOP = 0.01, N = 800;                       // 記住最近 8 秒
  const MIN_P = 60 / 185, MAX_P = 60 / 62;         // 62～185 BPM

  function create(sampleRate) {
    const env = new Float32Array(N);               // 鼓點強度（音量突然變大多少）
    const hop = Math.max(1, Math.round(sampleRate * HOP)), step = hop / sampleRate;
    const kLow = 1 - Math.exp(-2 * Math.PI * 180 / sampleRate), kHigh = 1 - Math.exp(-2 * Math.PI * 2500 / sampleRate);
    const S = { low: 0, hi: 0, eL: 0, eM: 0, eH: 0, all: 0, n: 0, pL: -9, pM: -9, pH: -9, w: 0, count: 0, since: 0, aL: 0, aA: 0, mL: 0.003, mA: 0.006 };
    const out = { time: 0, rms: 0, level: 0, peak: 0.02, kick: 0, period: 0.5, phase: 0, conf: 0, locked: false };
    let avg = 0;
    const at = (i) => env[((S.w - 1 - i) % N + N) % N];   // i 格以前

    function hopDone() {
      const rms = Math.sqrt(S.all / S.n);
      const f = (e, p) => { const v = Math.log10(Math.sqrt(e / S.n) + 1e-4); return [Math.max(0, v - p), v]; };
      const [dL, vL] = f(S.eL, S.pL), [dM, vM] = f(S.eM, S.pM), [dH, vH] = f(S.eH, S.pH);
      const quiet = rms < 0.0015;
      // 對數變化看「有沒有敲」（小聲也抓得到），實際大小看「敲多重」（分得出正拍的大鼓和反拍）
      const aL = Math.sqrt(S.eL / S.n), jL = Math.max(0, aL - S.aL), jA = Math.max(0, rms - S.aA);
      S.aL += (aL - S.aL) * (aL > S.aL ? 1 : 0.2); S.aA += (rms - S.aA) * (rms > S.aA ? 1 : 0.2);
      S.mL = Math.max(jL, S.mL * 0.9985, 2e-4); S.mA = Math.max(jA, S.mA * 0.9985, 4e-4);
      const flux = quiet || S.pL < -8 ? 0 : dL * 0.35 + dM * 0.3 + dH * 0.2 + 1.1 * jL / S.mL + 0.4 * jA / S.mA;
      S.pL += (vL - S.pL) * (vL > S.pL ? 1 : 0.25); S.pM += (vM - S.pM) * (vM > S.pM ? 1 : 0.25); S.pH += (vH - S.pH) * (vH > S.pH ? 1 : 0.25);
      S.eL = S.eM = S.eH = S.all = S.n = 0;
      env[S.w] = Math.min(1.5, flux); S.w = (S.w + 1) % N; S.count++;
      avg += (flux - avg) * 0.02;
      out.time += step; out.rms = rms;
      out.peak = Math.max(rms, out.peak * 0.99985, 0.004);
      const target = quiet ? 0 : Math.min(1, 0.35 + 0.75 * rms / out.peak);
      out.level += (target - out.level) * 0.06;
      out.kick = Math.max(flux > avg * 2.5 + 0.12 ? Math.min(1, flux * 1.6) : 0, out.kick * 0.93);
      out.phase += step / out.period; 
      if (++S.since >= 25 && S.count > 200) { S.since = 0; estimate(); }
    }

    // 每 0.25 秒重新估一次：自相關找速度，再用一排等距的梳子對齊拍點
    function estimate() {
      const len = Math.min(S.count, N);
      let mean = 0; for (let i = 0; i < len; i++) mean += at(i); mean /= len;
      if (mean < 1e-4) { out.conf *= 0.8; out.locked = out.conf > 0.12; return; }
      const x = new Float32Array(len); let e0 = 0;
      for (let i = 0; i < len; i++) { const a = at(i), b = i ? at(i - 1) : a, c = i + 1 < len ? at(i + 1) : a; x[i] = (a * 2 + b + c) / 4 - mean; e0 += x[i] * x[i]; }
      const ac = (lag) => {                        // lag 可以是小數
        const l = Math.floor(lag), fr = lag - l; let s = 0;
        for (let i = 0; i + l + 1 < len; i++) s += x[i] * (x[i + l] * (1 - fr) + x[i + l + 1] * fr);
        return s / e0 * len / (len - l);
      };
      let best = 0, bestP = out.period;
      for (let lag = MIN_P / step; lag <= MAX_P / step; lag += 0.5) {
        const p = lag * step, oct = Math.log2(p / 0.5);
        let sc = (ac(lag) + 0.6 * ac(lag * 2) + 0.35 * ac(lag * 4)) * Math.exp(-0.5 * (oct / 0.75) ** 2);
        if (Math.abs(p / out.period - 1) < 0.04) sc *= 1 + 0.25 * Math.min(1, out.conf * 2);   // 已經跟上了就不要亂跳
        if (sc > best) { best = sc; bestP = p; }
      }
      // 微調：長距離的自相關分得比較細
      let r = -1, fine = bestP;
      for (let d = -0.025; d <= 0.025; d += 0.0025) { const p = bestP * (1 + d), v = ac(p * 4 / step) + ac(p * 2 / step); if (v > r) { r = v; fine = p; } }
      const conf = Math.max(0, Math.min(1, best / 1.95));
      out.conf += (conf - out.conf) * 0.4; out.locked = out.conf > 0.12;
      if (!out.locked) return;
      const jump = Math.abs(fine / out.period - 1) > 0.06;
      out.period = jump ? fine : out.period + (fine - out.period) * 0.35;
      // 拍點：往回看 4～8 拍，看哪個位移踩到最多鼓點；近的比較重要
      const P = out.period / step, beats = Math.min(8, Math.floor(len / P) - 1); let bs = -1, bo = 0;
      for (let o = 0; o < P; o += 1) {
        let s = 0; for (let k = 0; k < beats; k++) { const i = Math.round(o + k * P); s += ((x[i] || 0) + 0.5 * ((x[i - 1] || 0) + (x[i + 1] || 0))) * (1 - k / (beats * 1.6)); }
        if (s > bs) { bs = s; bo = o; }
      }
      const want = (bo + 0.5) * step / out.period;  // 離上一拍過了幾分之幾拍
      let diff = want - (out.phase - Math.floor(out.phase)); diff -= Math.round(diff);
      out.phase += jump ? diff : diff * 0.5;
    }

    out.push = function (buf) {
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        S.low += (v - S.low) * kLow; S.hi += (v - S.hi) * kHigh;
        const h = v - S.hi, m = S.hi - S.low;
        S.eL += S.low * S.low; S.eM += m * m; S.eH += h * h; S.all += v * v;
        if (++S.n >= hop) hopDone();
      }
    };
    return out;
  }
  root.MomoBeat = { create };
  if (typeof module !== 'undefined') module.exports = root.MomoBeat;
})(typeof globalThis !== 'undefined' ? globalThis : this);
