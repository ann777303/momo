// OC 跳舞的歌詞：找有時間軸的歌詞，能逐字就逐字
// 順序：網易雲（常有逐字時間和中文翻譯）→ LRCLIB → 影片自己的字幕 → YouTube Music 的歌詞（沒有時間軸，平均分配）
const { net } = require('electron');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const CREDIT = /(版权|版權|管理方|录音作品|錄音作品|未经许可|未經許可)|^(作词|作曲|编曲|作詞|編曲|制作|製作|制作人|製作人|混音|母带|母帶|和声|和聲|吉他|贝斯|貝斯|鼓|出品|监制|監製|策划|策劃|录音|錄音|统筹|統籌|OP|SP|Lyricist|Composer|Arranger|Producer|Lyrics|Music)\s*[:：]/i;

async function getJSON(url, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await net.fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}

// ---------- 解析 ----------
const ts = (m, s) => parseInt(m, 10) * 60 + parseFloat(String(s).replace(':', '.'));

// 一般 LRC，也認得「增強版」的逐字標記 <mm:ss.xx>
function parseLrc(text) {
  const out = [];
  if (!text) return out;
  const offM = text.match(/\[offset:\s*(-?\d+)\]/i);
  const shift = offM ? -parseInt(offM[1], 10) / 1000 : 0;
  for (const raw of String(text).split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!tags.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, '');
    let words = null;
    if (/<\d+:\d+(?:[.:]\d+)?>/.test(body)) {
      words = [];
      const re = /<(\d+):(\d+(?:[.:]\d+)?)>([^<]*)/g;
      let m;
      while ((m = re.exec(body))) if (m[3]) words.push({ t: ts(m[1], m[2]) + shift, w: m[3] });
      for (let i = 0; i < words.length; i++) words[i].d = Math.max(0.05, ((words[i + 1] ? words[i + 1].t : words[i].t + 0.5) - words[i].t));
      if (!words.length) words = null;
    }
    const txt = (words ? words.map((w) => w.w).join('') : body).trim();
    for (const m of tags) out.push({ t: ts(m[1], m[2]) + shift, text: txt, words: words ? words.map((w) => ({ ...w })) : null });
  }
  return out.sort((a, b) => a.t - b.t);
}

// 網易雲逐字歌詞 yrc：[開始ms,長度ms](字開始ms,字長度ms,0)字…
function parseYrc(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = raw.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!m) continue;
    const words = [];
    const re = /\((\d+),(\d+),\d+\)([^(]*)/g;
    let w;
    while ((w = re.exec(m[3]))) if (w[3]) words.push({ t: +w[1] / 1000, d: +w[2] / 1000, w: w[3] });
    const textLine = words.map((x) => x.w).join('').trim();
    if (textLine) out.push({ t: +m[1] / 1000, d: +m[2] / 1000, text: textLine, words });
  }
  return out.sort((a, b) => a.t - b.t);
}

function finish(lines, trText) {
  const L = lines.filter((l) => !CREDIT.test(l.text));
  if (trText) {
    const tr = parseLrc(trText).filter((x) => x.text);
    for (const l of L) {
      const m = tr.find((x) => Math.abs(x.t - l.t) < 0.6);
      if (m && m.text !== l.text) l.tr = m.text;
    }
  }
  return L;
}

// ---------- 搜尋字串 ----------
function cleanArtist(a) {
  return String(a || '').replace(/\s*-\s*Topic$/i, '').replace(/(official|官方|频道|頻道|channel|vevo)/ig, '').trim();
}
function cleanTitle(t) {
  let s = String(t || '').replace(/\s*[-–|]\s*(YouTube|bilibili|哔哩哔哩|嗶哩嗶哩).*$/i, '');
  const m = s.match(/[「『]([^」』]+)[」』]/);
  if (m) return m[1].trim();
  s = s.replace(/【[^】]*】|\[[^\]]*\]|〖[^〗]*〗|（[^）]*）|\([^)]*\)/g, ' ');
  s = s.replace(/\b(official|music video|mv|m\/v|pv|lyrics?|lyric video|audio|hd|4k|cover)\b/ig, ' ');
  s = s.replace(/(中字|中文字幕|字幕|歌詞|歌词|翻唱|完整版|高音質|高音质|官方|動態歌詞|动态歌词)/g, ' ');
  s = s.replace(/\s(feat|ft)\.?\s.*$/i, '');
  return s.replace(/\s+/g, ' ').trim();
}
function buildQueries(s) {
  const t = cleanTitle(s.title), a = cleanArtist(s.artist), qs = [];
  const parts = t.split(/\s+[-–]\s+|\s*\/\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) qs.push(`${parts[1]} ${parts[0]}`, parts[1], parts[0]);
  else { if (a) qs.push(`${t} ${a}`); qs.push(t); }
  return [...new Set(qs.filter((q) => q && q.length > 1))];
}

// ---------- 來源 ----------
const NE = { Referer: 'https://music.163.com/' };
async function searchNetease(q) {
  const enc = encodeURIComponent(q);
  let j = await getJSON(`https://music.163.com/api/cloudsearch/pc?s=${enc}&type=1&limit=8&offset=0`, NE);
  let songs = j?.result?.songs;
  if (!Array.isArray(songs)) { j = await getJSON(`https://music.163.com/api/search/get?s=${enc}&type=1&limit=8`, NE); songs = j?.result?.songs; }
  if (!Array.isArray(songs)) return [];
  return songs.map((s) => ({
    source: 'netease', id: String(s.id), title: s.name,
    artist: (s.ar || s.artists || []).map((a) => a.name).join(', '), duration: (s.dt || s.duration || 0) / 1000
  }));
}
async function searchLrclib(q) {
  const j = await getJSON(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { 'Lrclib-Client': 'MoMo desktop pet (https://github.com/ann777303/momo)' });
  if (!Array.isArray(j)) return [];
  return j.filter((s) => s.syncedLyrics).slice(0, 8).map((s) => ({
    source: 'lrclib', id: String(s.id), title: s.trackName, artist: s.artistName, duration: s.duration || 0, lrc: s.syncedLyrics
  }));
}
async function search(q) {
  const [a, b] = await Promise.all([searchNetease(q), searchLrclib(q)]);
  return [...a, ...b];
}

// 取一首的歌詞，回傳 { lines, word }
async function fetchItem(item) {
  if (item.source === 'lrclib') {
    let lrc = item.lrc;
    if (!lrc) { const j = await getJSON(`https://lrclib.net/api/get/${item.id}`); lrc = j?.syncedLyrics || ''; }
    const lines = finish(parseLrc(lrc));
    return { lines, word: lines.some((l) => l.words) };
  }
  // 網易雲：先試新版介面（有逐字 yrc），不行再用舊版
  let j = await getJSON(`https://music.163.com/api/song/lyric/v1?id=${item.id}&lv=-1&kv=-1&tv=-1&yv=-1&ytv=-1`, NE);
  if (!j || (!j.lrc && !j.yrc)) j = await getJSON(`https://music.163.com/api/song/lyric?id=${item.id}&lv=-1&tv=-1`, NE);
  if (!j) return { lines: [], word: false };
  const yrc = j.yrc?.lyric ? parseYrc(j.yrc.lyric) : [];
  if (yrc.length > 3) {
    const lines = finish(yrc, j.ytlrc?.lyric || j.tlyric?.lyric || '');
    return { lines, word: true };
  }
  const lines = finish(parseLrc(j.lrc?.lyric || ''), j.tlyric?.lyric || '');
  return { lines, word: lines.some((l) => l.words) };
}

const SRC = { netease: '網易雲', lrclib: 'LRCLIB' };

// 搜到的歌名要跟正在播的歌有關，避免亂配到別首
const norm = (x) => String(x || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
function relevant(r, src) {
  const hay = norm(src.title + ' ' + (src.artist || ''));
  const t = norm(String(r.title || '').replace(/\s*[\(（\[【].*$/, ''));
  if (!t || !hay) return false;
  if (hay.includes(t)) return true;
  const set = new Set(t);
  let hit = 0;
  for (const ch of set) if (hay.includes(ch)) hit++;
  return hit / set.size >= 0.6;
}

// 自動找：src = { title, artist, dur, kind, site }；media = 默默的影音視窗模組
async function auto(src, media) {
  const dur = src.dur || 0;
  for (const q of buildQueries(src)) {
    const results = (await search(q)).filter((r) => relevant(r, src));
    if (!results.length) continue;
    const close = (r) => !dur || !r.duration || Math.abs(r.duration - dur) <= 4;
    const ordered = [...results.filter(close).sort((a, b) => (a.source === 'netease' ? -1 : 1) - (b.source === 'netease' ? -1 : 1)), ...results.filter((r) => !close(r))];
    for (const r of ordered.slice(0, 4)) {
      const ly = await fetchItem(r);
      if (ly.lines.length > 3) return { ...ly, item: { ...r, lrc: undefined }, label: `${r.title}（${SRC[r.source]}）`, synced: true };
    }
  }
  if (src.kind === 'momo' && media && (src.site === 'yt' || src.site === 'bili')) {
    const r = await media.op({ op: 'transcript' }).catch(() => null);
    if (r && r.text) {
      const lines = r.text.split('\n').map((l) => { const m = l.match(/^\[(\d+):(\d+)\]\s*(.*)$/); return m ? { t: +m[1] * 60 + +m[2], text: m[3] } : null; }).filter((x) => x && x.text);
      if (lines.length > 3) return { lines, word: false, label: '影片字幕', synced: true };
    }
  }
  if (src.kind === 'momo' && media && src.site === 'ytm') {
    const r = await media.op({ op: 'lyrics' }).catch(() => null);
    if (r && r.text && dur) {
      const plain = r.text.split('\n').map((x) => x.trim()).filter(Boolean);
      const a = dur * 0.06, b = dur * 0.95, step = (b - a) / plain.length;
      return { lines: plain.map((x, i) => ({ t: a + i * step, text: x })), word: false, label: 'YouTube Music（大約對齊）', synced: false };
    }
  }
  return null;
}

// 判斷要不要翻譯：有假名、韓文或大部分是英文字母就翻
function needsTranslation(lines) {
  const s = lines.map((l) => l.text).join(' ');
  if (!s.trim()) return false;
  if (/[\u3040-\u30ff\uac00-\ud7af]/.test(s)) return true;
  const latin = (s.match(/[A-Za-z]/g) || []).length, han = (s.match(/[\u3400-\u9fff]/g) || []).length;
  return latin > han * 2 && latin > 20;
}

module.exports = { auto, search, fetchItem, parseLrc, parseYrc, cleanTitle, needsTranslation, SRC };
