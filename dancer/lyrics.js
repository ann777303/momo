// 節奏的歌詞：找有時間軸的歌詞，能逐字就逐字
// 順序：網易雲（常有逐字時間和中文翻譯）→ LRCLIB → 影片自己的字幕 → YouTube Music 的歌詞（沒有時間軸，平均分配）
const { net } = require('electron');
const s2t = require('opencc-js/cn2t').Converter({ from: 'cn', to: 'tw' }), t2s = require('opencc-js/t2cn').Converter({ from: 'tw', to: 'cn' });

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

// ---------- 簡繁 ----------
// 網易雲的歌詞幾乎都是簡體。整首沒有假名、韓文，而且有簡體才有的字，就轉成繁體；日文歌的漢字不能動
const KANA = /[\u3040-\u30ff\uac00-\ud7af]/;
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
const isSimp = (s) => { const a = String(s).replace(/[^\u3400-\u9fff]/g, ''); return !!a && diff(a, s2t(a)) > 3 * diff(a, t2s(a)); };
const toTrad = (s) => (isSimp(s) ? s2t(s) : s);
function tradLines(lines) {
  const all = lines.map((l) => l.text).join('\n'), conv = !KANA.test(all) && isSimp(all);
  const trS = isSimp(lines.map((l) => l.tr || '').join(''));
  for (const l of lines) {
    if (l.tr && trS) l.tr = s2t(l.tr);
    if (!conv) continue;
    const t = s2t(l.text);
    if (l.words) { const src = l.words.map((w) => w.w).join(''), full = s2t(src); if (full.length === src.length) { let i = 0; for (const w of l.words) { const n = w.w.length; w.w = full.slice(i, i + n); i += n; } } else for (const w of l.words) w.w = s2t(w.w); }
    l.text = t;
  }
  return lines;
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
  return tradLines(L);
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
  // 有些官方標題把歌名放在括號裡，例如「歌手【歌名 English】Official MV」
  for (const m of String(s.title || '').matchAll(/[【\[〖]([^】\]〗]+)[】\]〗]/g)) {
    const x = m[1].replace(/\b(official|music|video|mv|m\/v|pv|lyrics?|audio|hd|4k|live)\b/ig, ' ').trim();
    if (!x || /字幕|歌詞|歌词|中字|高音|完整|官方/.test(x)) continue;
    const han = (x.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g) || []).join(' ');
    if (han) qs.push(`${han} ${a.split(/\s/)[0]}`, han); else qs.push(x);
  }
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
const norm = (x) => t2s(String(x || '')).toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
// 分數：歌名對、歌手對、長度接近。簡體繁體先統一成一種再比，不然「說好不哭」配不到「说好不哭」
function score(r, src) {
  const hay = norm(src.title + ' ' + (src.artist || '')), title = norm(cleanTitle(src.title));
  const t = norm(String(r.title || '').replace(/\s*[\(（\[【].*$/, ''));
  if (!t || !hay) return -9;
  let ti = 0;
  if (title === t) ti = 1; else if (hay.includes(t)) ti = t.length >= 2 ? 0.9 : 0.5;
  else { const set = new Set(t); let hit = 0; for (const ch of set) if (hay.includes(ch)) hit++; ti = hit / set.size >= 0.75 && set.size >= 3 ? 0.6 : 0; }
  if (!ti) return -9;
  const ar = String(r.artist || '').split(/[,、\/&]|\sfeat\.?\s/i).map(norm).filter((x) => x.length > 1).some((x) => hay.includes(x)) ? 1 : 0;
  const gap = src.dur && r.duration ? Math.abs(r.duration - src.dur) : null, du = gap == null ? 0.3 : gap <= 3 ? 1 : gap <= 8 ? 0.6 : gap <= 40 ? 0 : -0.8;
  if (!ar && ti < 0.9 && du < 0.6) return -9;       // 只有歌名有點像、其他都對不上：寧可不要
  if (!ar && t.length < 2 && du < 1) return -9;
  return ti * 2 + ar * 1.5 + du * 1.6 + (r.source === 'netease' ? 0.3 : 0) - (/伴奏|instrumental|karaoke|live|remix|dj|翻唱|cover/i.test(r.title) && !/伴奏|instrumental|karaoke|live|remix|dj|翻唱|cover/i.test(src.title) ? 1 : 0);
}

// 自動找：src = { title, artist, dur, kind, site }；media = 默默的影音視窗模組
async function auto(src, media) {
  const dur = src.dur || 0;
  const seen = new Map();
  for (const q of buildQueries(src)) {
    for (const r of await search(q)) { const k = r.source + r.id; if (!seen.has(k)) seen.set(k, { r, s: score(r, src), done: false }); }
    const good = [...seen.values()].filter((x) => x.s > 0 && !x.done).sort((a, b) => b.s - a.s);
    for (const x of good.slice(0, 4)) {
      x.done = true;
      const ly = await fetchItem(x.r);
      if (ly.lines.length > 3) {
        const gap = dur && x.r.duration ? Math.round(dur - x.r.duration) : 0;
        return { ...ly, item: { ...x.r, lrc: undefined }, label: `${toTrad(x.r.title)}（${SRC[x.r.source]}）${Math.abs(gap) > 8 ? `，長度差 ${Math.abs(gap)} 秒，時間可能要調` : ''}`, synced: true };
      }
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

module.exports = { toTrad, auto, search, fetchItem, parseLrc, parseYrc, cleanTitle, needsTranslation, SRC };
