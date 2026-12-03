// 小音響的歌詞字幕：換歌時找有時間軸的歌詞（LRCLIB 免費公開資料庫），
// 找不到再用 YouTube／Bilibili 影片本身的字幕，最後才用 YouTube Music 的歌詞（沒有時間軸，只能大約對齊）
const { net } = require('electron');
const UA = { 'User-Agent': 'MoMo desktop pet (https://github.com/ann777303/momo)' };
const clean = t => String(t || '').replace(/[\(（\[【「][^\)）\]】」]*(official|mv|m\/v|video|audio|lyric|歌詞|字幕|完整版|官方|hd|4k|live|ver\.?)[^\)）\]】」]*[\)）\]】」]/gi, '').replace(/\s*[-|｜]\s*(official|mv).*$/i, '').replace(/\s+feat\..*$/i, '').trim();
function parseLrc(txt) {
  const out = [];
  for (const line of String(txt).split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]; if (!tags.length) continue;
    const s = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) out.push({ t: +m[1] * 60 + +m[2], s });
  }
  return out.sort((a, b) => a.t - b.t);
}
async function getJSON(url) { const r = await net.fetch(url, { headers: UA }); return r.ok ? r.json() : null; }
async function lrclib(s) {
  const title = clean(s.title), artist = clean(s.artist);
  let j = null;
  try { const q = new URLSearchParams({ track_name: title, artist_name: artist }); if (s.dur) q.set('duration', String(Math.round(s.dur))); j = await getJSON('https://lrclib.net/api/get?' + q); } catch {}
  if (!j || !j.syncedLyrics) {
    try { const L = await getJSON('https://lrclib.net/api/search?' + new URLSearchParams({ q: `${title} ${artist}`.trim() })) || [];
      j = L.find(x => x.syncedLyrics && (!s.dur || Math.abs(x.duration - s.dur) < 5)) || L.find(x => x.syncedLyrics) || j || L.find(x => x.plainLyrics) || null; } catch {}
  }
  if (j && j.syncedLyrics) return { synced: true, lines: parseLrc(j.syncedLyrics), src: 'LRCLIB' };
  if (j && j.plainLyrics) return { synced: false, lines: j.plainLyrics.split(/\r?\n/).map(x => x.trim()).filter(Boolean).map(x => ({ s: x })), src: 'LRCLIB' };
  return null;
}
async function find(s, media) {
  const a = await lrclib(s).catch(() => null);
  if (a && a.synced) return a;
  if (s.site === 'yt' || s.site === 'bili') {                       // 影片自己的字幕有時間
    const r = await media.op({ op: 'transcript' }).catch(() => null);
    if (r && r.text) { const lines = r.text.split('\n').map(l => { const m = l.match(/^\[(\d+):(\d+)\]\s*(.*)$/); return m ? { t: +m[1] * 60 + +m[2], s: m[3] } : null; }).filter(Boolean); if (lines.length > 3) return { synced: true, lines, src: '影片字幕' }; }
  }
  if (a) return a;
  if (s.site === 'ytm') { const r = await media.op({ op: 'lyrics' }).catch(() => null); if (r && r.text) return { synced: false, lines: r.text.split('\n').map(x => x.trim()).filter(Boolean).map(x => ({ s: x })), src: 'YouTube Music' }; }
  return null;
}
let key = '', busy = false;
async function track(s, media, send) {
  if (!s || !s.title) return;
  const k = s.title + '|' + (s.artist || '');
  if (k === key || busy) return;
  key = k; busy = true;
  try { const r = await find(s, media); if (key === k) send({ key: k, ...(r || { lines: [], none: true }) }); }
  finally { busy = false; }
}
module.exports = { track, parseLrc, clean };
