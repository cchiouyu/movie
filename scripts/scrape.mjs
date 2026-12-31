// 抓取台北（含新北）、台中、台南的場次，各存成一個檔：data/taipei.json、data/taichung.json、data/tainan.json
// - 秀泰影城：直接讀秀泰官網的公開資料（有確切廳號，也有較多天的場次）
// - 日日新、親親、時代：各自的官網（scripts/sources.mjs），官網有的日期用官網，沒有的日期用開眼
// - 威秀：官網（經台灣代抓服務）
// - 其他影城：開眼電影網
// 由 GitHub Actions 定時執行（.github/workflows/showtimes.yml），也可在本機執行：node scripts/scrape.mjs [taipei|taichung|tainan …]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { OFFICIAL, gistFile } from './sources.mjs';

const BASE = 'https://www.atmovies.com.tw';
// id：開眼的區域代號（台北區包含新北）；exclude：不收的二輪戲院，早就上映過的片會被當成「即將上映」
const AREAS = {
  taichung: { id: 'a04', name: '台中', exclude: ['全球影城'] },
  taipei: { id: 'a02', name: '台北', exclude: ['景美佳佳戲院'] },
  tainan: { id: 'a06', name: '台南', exclude: ['全美戲院'] },
};
let AREA = null, OUT = null;   // 現在抓的區域（main 依序設定）
const RATINGS = new URL('../data/ratings.json', import.meta.url);
// 片名以外的英文片名（秀泰的 nameAlternative），用來合併不同來源的同一部片
const EN_TITLE = new Map();
const UA = 'Mozilla/5.0 (personal showtime viewer; low frequency)';
const DELAY_MS = 800;

const RATING = { G: '普遍級', P: '保護級', F2: '輔12級', F5: '輔15級', R: '限制級' };

const SHOWTIMES_API = 'https://capi.showtimes.com.tw/4/app/bootstrap';
const ST_RATING = { g: '普遍級', p: '保護級', pg12: '輔12級', pg15: '輔15級', r: '限制級' };

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path) {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(BASE + path, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
      const html = await res.text();
      await sleep(DELAY_MS);
      return html;
    } catch (e) {
      lastErr = e;
      await sleep(2000 * (i + 1));
    }
  }
  throw lastErr;
}

const text = s => s
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim();

// 區域頁 → 影城清單
function parseTheaters(html) {
  const list = [];
  const seen = new Set();
  const re = new RegExp(`<a[^>]+href="/showtime/(t\\w+)/${AREA.id}/"[^>]*>([\\s\\S]*?)</a>`, 'g');
  for (const m of html.matchAll(re)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    list.push({ id: m[1], name: text(m[2]) });
  }
  return list;
}

// 影城頁 → 日期、官網、各片場次
function parseTheaterPage(html, theaterId) {
  const dateM = html.match(/<h3>\s*(\d{4})\/(\d{2})\/(\d{2})/);
  const date = dateM ? `${dateM[1]}-${dateM[2]}-${dateM[3]}` : null;
  const siteM = html.match(/網站:\s*<a href="([^"]+)"/);
  const otherDates = [...new Set([...html.matchAll(new RegExp(`/showtime/${theaterId}/${AREA.id}/(\\d{8})/`, 'g'))].map(m => m[1]))];

  const films = [];
  const shows = [];
  const blocks = html.split('id="theaterShowtimeTable"').slice(1);
  for (const b of blocks) {
    const fm = b.match(/class="filmTitle">[\s\S]*?<a href="\/movie\/([^/"]+)\/">([\s\S]*?)<\/a>/);
    if (!fm) continue;
    const filmId = fm[1];
    const title = text(fm[2]);
    const runtime = +(b.match(/片長：(\d+)分/)?.[1] || 0) || null;
    const cer = b.match(/cer_([A-Za-z0-9]+)\.gif/)?.[1];
    films.push({ id: filmId, title, runtime, rating: RATING[cer] || null });

    const versions = [...b.matchAll(/class="filmVersion">([^<]*)/g)].map(m => text(m[1])).filter(Boolean);
    // 只取「其他戲院」連結之前、海報區塊之後的時間
    const end = b.indexOf('theaterElse');
    const body = end > 0 ? b.slice(0, end) : b;
    for (const tm of body.matchAll(/<li>\s*(\d{1,2})[：:](\d{2})\s*<\/li>/g)) {
      shows.push({ f: filmId, t: theaterId, d: date, time: `${tm[1].padStart(2, '0')}:${tm[2]}`, v: versions });
    }
  }
  return { date, site: siteM?.[1] || null, otherDates, films, shows };
}

const normName = s => String(s || '').replace(/\s|影城|戲院/g, '');
// 秀泰官網叫「台北欣欣秀泰」、開眼叫「欣欣秀泰」：比對時不看開頭的城市名
const stName = s => normName(s).replace(/^台[北中南]/, '');
// 比對片名時忽略標點、空白，並把常見異體字視為相同
const normTitle = s => String(s || '').normalize('NFKC').toLowerCase().replace(/祕/g, '秘').replace(/臺/g, '台')
  .replace(/[\s:：·・\-－—_,，.。!！?？'"“”‘’「」『』()（）《》〈〉\[\]【】&＆~～]/g, '');

const stData = j => { const p = j?.payload || j; if (!p?.eventsForCorporations || !p?.programs) throw new Error('秀泰資料格式改了'); return p; };
// 官網拒絕排程時（2026/12/26 起 HTTP 403）：讀手機「捷徑」存到 Gist 的同一份資料。直接存的 JSON、或 Base64 過的都可以
async function getShowtimesGist() {
  const s = await gistFile('showtimes.json', '秀泰');
  let j; try { j = JSON.parse(/^\s*[{<]/.test(s) ? s : Buffer.from(s, 'base64').toString('utf8')); } catch { throw new Error('秀泰 Gist 的內容不是場次資料（手機也被官網擋了？）'); }
  const p = stData(j), first = Math.min(...Object.values(p.eventsForCorporations).flatMap(c => (c.events || []).map(e => Date.parse(e.startedAt) || Infinity)));
  // 官網只列當天之後的場次：最早的一場在前天以前，就是手機沒有更新到
  if (!(first > Date.now() - 48 * 3600e3)) throw new Error('秀泰 Gist 是舊資料');
  return p;
}
async function getShowtimesBootstrap() {
  try { return await getShowtimesOfficial(); }
  catch (e) {
    const p = await getShowtimesGist().catch(g => { throw new Error(`${e.message}；${g.message}`); });
    console.log(`秀泰官網讀不到（${e.message}），用手機捷徑存的`);
    return p;
  }
}
async function getShowtimesOfficial() {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(SHOWTIMES_API, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return stData(await res.json());
    } catch (e) {
      if (i >= 2 || e.message === 'HTTP 403') throw e;       // 403 是官網拒絕，不要一直試
      await sleep(5000 * (i + 1));
    }
  }
}

// 秀泰的版本字串，例如「SCREENX 3D IV 英語」→ ['SCREENX', '3D', 'INFINITY VISION', '英語版']
// IV＝INFINITY VISION（迪士尼認證的大銀幕場次，秀泰、威秀都用縮寫 IV）
function stVersions(format) {
  const MAP = { '數位': null, 'IV': 'INFINITY VISION', 'ULTRA': 'ULTRA 4DX', '丹普': '丹普廳', 'LG_LED': 'LG LED' };
  return String(format || '').replace(/LG LED Cinema/i, 'LG_LED').split(/\s+/).filter(Boolean)
    .map(t => t in MAP ? MAP[t] : /語$/.test(t) ? t + '版' : t)
    .filter(Boolean);
}

// 開眼還沒寫片長、或只先填 100 分的：影城官網有寫就用官網的
const setLen = (f, min) => { if (f && min >= 30 && (!f.runtime || (f.runtime === 100 && Math.abs(min - 100) > 5))) f.runtime = Math.round(min); };

// 把秀泰某間影城的場次轉成跟開眼一樣的格式
function showtimesShows(boot, corpId, theaterId, films) {
  const E = boot.eventsForCorporations[String(corpId)];
  if (!E?.events?.length) return [];
  const venues = Object.fromEntries((E.venues || []).map(v => [v.id, v]));
  const programs = Object.fromEntries(boot.programs.map(p => [p.id, p]));
  const byTitle = new Map([...films.values()].map(f => [normTitle(f.title), f.id]));
  const cutoff = Date.now() - 3 * 3600e3;
  const out = [];
  for (const e of E.events) {
    if (e.status !== 'active') continue;
    const prog = programs[e.programId];
    if (!prog) continue;
    const ms = Date.parse(e.startedAt);
    if (!(ms > cutoff)) continue;
    // 用台北時間；00:00–04:59 跟開眼一樣算在前一天
    const t = new Date(ms + 8 * 3600e3);
    const hh = t.getUTCHours();
    const day = new Date(ms + 8 * 3600e3 - (hh < 5 ? 86400e3 : 0));
    const d = day.toISOString().slice(0, 10);
    const time = `${String(hh).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`;

    let name = prog.name.replace(/\s+/g, ' ').trim();
    const extra = [];
    // 「劇場版 吉伊卡哇 人魚島的秘密 (國語版)」：語言版本不是片名的一部分，拆成版本標籤
    const lv = name.match(/^(.*?)\s*[（(]([^（）()]{1,2}語版|中文版|原文版)[）)]$/);
    if (lv) { name = lv[1]; extra.push(lv[2]); }
    let fid = byTitle.get(normTitle(name));
    setLen(films.get(fid), prog.duration / 60);
    // 「片名 首日首場特別場」「片名（重映版）」這類：併回原本那部片，後綴當成版本標籤
    if (!fid) {
      const split = splitVariant(name, byTitle);
      if (split) { fid = split.fid; name = split.title || name; extra.push(split.label); }
    }
    if (!fid) {
      fid = 'st' + prog.id;
      if (!films.has(fid)) {
        films.set(fid, { id: fid, title: name, runtime: prog.duration ? Math.round(prog.duration / 60) : null, rating: ST_RATING[prog.rating] || null });
      }
      if (prog.nameAlternative) EN_TITLE.set(fid, prog.nameAlternative);
      byTitle.set(normTitle(name), fid);
    }
    const room = venues[e.venueId]?.room || null;
    const v = [...new Set([...extra, ...stVersions(e.meta?.format)])];
    out.push({ f: fid, t: theaterId, d, time, v, ...(room ? { r: room } : {}) });
  }
  return out;
}

/** 英文片名幾乎一樣：各家偶爾打錯一兩個字母（秀泰「THE ANGRY BIRD MOVIE 3」少了 s），數字要一樣。中文片名已經對上時才用 */
function enNear(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 8 || Math.abs(a.length - b.length) > 2 || a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false;
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= 2;
}
const enOnly = s => String(s || '').replace(/^.*[\u3400-\u9fff][^A-Za-z\d]*/, '').trim();
/** 開眼跟官網的片名差很多的片（「復仇者聯盟5」和「復仇者聯盟：末日崛起」）：傳回 [片, TMDB 的台灣片名]，跟官網寫的一樣。
 *  平常靠秀泰官網的英文片名連起來，秀泰讀不到時靠這個；比對得不太有把握的不用 */
async function tmdbNames(list, all = false) {                    // all：片名一樣的也要
  const out = [];
  let tm = {};
  try { tm = JSON.parse(await readFile(new URL('../data/tmdb.json', import.meta.url), 'utf8')).films || {}; } catch {}
  for (const f of list) {
    if (/^(st|o)/.test(f.id) || !tm[f.id]?.id || tm[f.id].w) continue;
    try {
      const t = JSON.parse(await readFile(new URL(`../data/m/${tm[f.id].id}.json`, import.meta.url), 'utf8')).title;
      if (t && (all || normTitle(t) !== normTitle(f.title))) out.push([f, t]);
    } catch {}
  }
  return out;
}

/** 片名結尾的版本說明（前面空一格或用括號），可以有好幾段：「彩蛋版」「特別場」「彩蛋版【末日模式】」。
 *  「劇場版」「電影版」「【無限列車篇】」是片名的一部分，不拆；直播另外處理 */
function baseTitle(title) {
  let base = title;
  const labels = [];
  for (;;) {
    const br = base.match(/^(.{2,}?)\s*(?:[（(]([^（）()]{1,20})[）)]|[【〔\[]([^【】〔〕\[\]]{1,20})[】〕\]])$/);
    const m = br ? [0, br[1], (br[2] || br[3]).trim()] : base.match(/^(.{2,}?)\s+([^\s（()）：:【】]{1,10}(?:版|場|模式))$/);
    const note = m && !/直播|LIVE/i.test(m[2]) && !SEQUEL.test(m[2]) && !/[篇部集章季]$/.test(m[2]) && (br?.[3] || /(版|場|模式)$/.test(m[2]));
    if (!note) return { base: base.trim(), labels };
    base = m[1]; labels.unshift(m[2]);
  }
}

// 接在片名後面、看起來是版本或活動的字（「沙丘：第三部」的「第三部」不是，那是另一部片）
const VERSION = /(版|場|趴|模式|重映|修復|紀念|直播)$/, FORMAT = /^(IMAX|4DX|[23]D|\d+K|數位|經典|全新|LIVE|VIEWING|INFINITY|VISION)$/i;
const SEQUEL = /^第.{1,3}[部集章季篇]|^([一二三四五六七八九十\d]+[部集章季篇]?|[上下][集部篇]?|[前後]篇)$|(劇場|電影|動畫|真人|影集)版$/;
const isVersion = (s, tail) => s.split(' ').every(x => (tail.test(x) || FORMAT.test(x)) && !SEQUEL.test(x));
// 特別活動的場次：這一區沒有原本那部片可以併時，也從片名拆出來
const EVENT = '(?:特別|搶先|首映|點映|優先|限定|見面|應援|口碑|夜貓|跑趴)場';
const EVENT_TAIL = new RegExp(`^(.{2,}?)[\\s\\-－]+([^\\s\\-－]{0,8}${EVENT})$`), STUCK = new RegExp(`(版|重映|修復|${EVENT})$`);
function splitVariant(name, byTitle) {
  const b = baseTitle(name), known = b.labels.length && byTitle.get(normTitle(b.base));
  if (known) return { fid: known, label: b.labels.join('｜') };       // ｜：normVersions 會拆成兩個標籤
  const paren = name.match(/^(.*?)\s*[（(]([^（）()]+)[）)]\s*$/);
  if (paren && !SEQUEL.test(paren[2].trim())) {
    const fid = byTitle.get(normTitle(paren[1]));
    if (fid) return { fid, label: paren[2].trim() };
  }
  const parts = name.split(/\s*[\s：:]\s*/);
  for (let i = parts.length - 1; i > 0; i--) {
    const fid = byTitle.get(normTitle(parts.slice(0, i).join(' '))), label = parts.slice(i).join(' ');
    if (fid && isVersion(label, VERSION)) return { fid, label };
  }
  // 「燕尾蝶4K全新修復版」：已知片名後面直接接版本說明
  const n = normTitle(name);
  let best = null;
  for (const [t, fid] of byTitle) {
    if (t.length >= 2 && n.startsWith(t) && n.length > t.length && (!best || t.length > best.t.length)) best = { t, fid };
  }
  if (best) {
    let i = 0;
    while (i < name.length && normTitle(name.slice(0, i)).length < best.t.length) i++;
    const rest = name.slice(i).replace(/^[\s\-－]+/, '').trim();
    if (isVersion(rest, STUCK)) return { fid: best.fid, label: rest };
  }
  const ev = name.match(EVENT_TAIL);
  return ev ? { fid: null, title: ev[1].trim(), label: ev[2] } : null;
}

async function scrapeAtmovies(th, films, shows, prev) {
  const first = parseTheaterPage(await get(`/showtime/${th.id}/${AREA.id}/`), th.id);
  th.site = first.site;
  const pages = [first];
  for (const d of first.otherDates) {
    pages.push(parseTheaterPage(await get(`/showtime/${th.id}/${AREA.id}/${d}/`), th.id));
  }
  for (const p of pages) {
    for (const f of p.films) if (!films.has(f.id)) films.set(f.id, f);
    shows.push(...p.shows.filter(s => s.d));
  }
  // 清晨開眼的影城頁還停在昨天，點到今天卻是空的（之後才補上）：上次抓到過的先留著，不要被空的蓋掉
  const today = showDay();
  for (const p of pages) {
    if (p.shows.length || !p.date || p.date < today) continue;
    const old = (prev?.shows || []).filter(s => s.t === th.id && s.d === p.date);
    if (!old.length) continue;
    for (const s of old) {
      const f = films.has(s.f) ? null : prev.films?.find(x => x.id === s.f);
      if (f) films.set(f.id, f);
      shows.push(s);
    }
    p.kept = old.length;
  }
  console.log(`✓ ${th.name}（開眼）：${pages.map(p => `${p.date} ${p.shows.length} 場${p.kept ? `（開眼是空的，沿用上次 ${p.kept} 場）` : ''}`).join('、')}`);
}

const VERSION_ALIAS = [
  [/^(IV|IV版|INFINITY ?VISION ?版?)$/i, 'INFINITY VISION'],
  [/^(DVA|Dolby ?Vision ?\+? ?(and )?Atmos|杜比視界.*全景聲)$/i, 'Dolby Vision+Atmos'],
];
const LOOSE = /^[\s\-－:：）)》】』」&＆]+|[\s\-－:：（(《【『「&＆]+$/g;   // 拆字後前後剩下的符號
function normVersions(list) {
  const out = [];
  for (const raw of list) {
    for (let part of String(raw).replace(/\u3000/g, ' ').split(/[｜|]/)) {
      // 前後黏著的連字號、半個括號，整個包起來的括號：「》黑白版」「-搶先特別場」「(最後上映日)」
      part = part.replace(LOOSE, '').replace(/^[（(《【『「]([^（）()《》【】『』「」]+)[）)》】』」]?$/, '$1');
      if (!part) continue;
      // 前後黏著的「特別場」「日語版」「黑白版」拆開
      const pre = part.match(/^(特別場|首映場|夜貓場)(.+)$/);
      if (pre) { out.push(pre[1]); part = pre[2]; }
      const suf = part.match(/^(.+?)((?:[\u4e00-\u9fff]{1,2}語|中英文|中文|英文|日文|黑白)版)$/);
      if (suf && /[A-Za-z]/.test(suf[1])) { part = suf[1]; out.push(suf[2]); }
      // 「IV 4DX」「IV 3D版」「Dolby Cinema INFINIT…」（開眼會截斷）：INFINITY VISION 和另一種規格分開
      const iv = part.match(/^IV\s+(.+)$/i) || part.match(/^(Dolby ?Cinema)\s*INFINIT.*$/i);
      if (iv) { part = iv[1].replace(/^3D版$/, '3D'); out.push('INFINITY VISION'); }
      const two = part.match(/^INFINITY ?VISION\s+(\S.*)$/i);
      if (two) { part = two[1]; out.push('INFINITY VISION'); }
      // 「LUXE-3D」「MX4D-3D」
      const dim = part.match(/^(.+?)[-－]([23]D)$/i);
      if (dim) { part = dim[1]; out.push(dim[2].toUpperCase()); }
      if (/^K.*修復版?$/.test(part)) part = '4' + part;   // 開眼偶爾把「4K」的 4 切掉
      // 同一種版本各家寫法不同：「3D版」「3D數位版」「4DX版」「彩蛋」「彩蛋3D版」「4K數位修復」「英文」
      const d3 = part.match(/^(.*?)3D(?:數位)?版?$/i);
      if (d3 && !/[A-Za-z\d]$/.test(d3[1])) { out.push('3D'); part = d3[1].replace(LOOSE, ''); if (!part) continue; }
      part = part.trim().replace(/^彩蛋$/, '彩蛋版').replace(/修復$/, '修復版').replace(/^([\x21-\x7e][\x20-\x7e]*)版$/, '$1').replace(/^((?:.|印尼)[語文])$/, '$1版');
      for (const [re, name] of VERSION_ALIAS) if (re.test(part)) part = name;
      out.push(part);
    }
  }
  return [...new Set(out)].filter(v => !/^(2D|數位版?|待定)$/i.test(v));
}

/** 官網讀不到時：開眼只有今天的場次，之後的日期沿用上次官網的（最多沿用 12 小時，避免一直掛著舊資料） */
function keepOfficial(th, shows, films, prev) {
  const old = prev?.theaters?.find(t => t.id === th.id);
  const since = old?.kept || (['official', 'showtimes'].includes(old?.src) && prev.updated);
  if (!since || !(Date.now() - Date.parse(since) < 12 * 3600e3)) return;
  const have = new Set(shows.filter(s => s.t === th.id).map(s => s.d)), today = showDay();
  const add = prev.shows.filter(s => s.t === th.id && s.d >= today && !have.has(s.d));
  for (const s of add) {
    const f = prev.films.find(x => x.id === s.f);
    if (f && !films.has(f.id)) films.set(f.id, f);
  }
  shows.push(...add);
  th.kept = since;
  console.log(`  ${th.name}：沿用上次官網的 ${add.length} 場（之後的日期）`);
}

/** 秀泰官網讀不到、改用開眼時：開眼沒寫廳號，站前秀泰就分不出 1 館、2 館。用上次官網的補：同一片、同一天、同一時間就是同一場
 *  （官網排好的廳幾乎不改）。補好的會存起來，下次接著用；SCREENX、4DX 這類固定在同一個廳的，新的場次也補得到 */
const FIXED_HALL = /SCREENX|4DX|Dolby|LG LED|REMMI|丹普/;
function carryRooms(th, shows, films, prev) {
  const mine = shows.filter(s => s.t === th.id && !s.r), old = (prev?.shows || []).filter(s => s.t === th.id && s.r);
  if (!mine.length || !old.length) return;
  const name = new Map(prev.films.map(f => [f.id, normTitle(f.title)])), at = new Map(), hall = new Map();
  const put = (m, k, x) => (m.get(k) || m.set(k, new Set()).get(k)).add(x);
  const fixed = v => v.filter(x => FIXED_HALL.test(x)).map(x => x.replace(/^3D /, ''));
  for (const s of old) {
    for (const f of [s.f, name.get(s.f)]) if (f) put(at, `${s.d}|${s.time}|${f}`, s);
    for (const v of fixed(s.v)) put(hall, v, s.r);
  }
  const only = rooms => { const u = [...new Set(rooms)]; return u.length === 1 ? u[0] : null; };   // 同一時間有兩個廳，分不出來就不寫
  let n = 0;
  for (const s of mine) {
    const same = [...(at.get(`${s.d}|${s.time}|${s.f}`) || at.get(`${s.d}|${s.time}|${normTitle(films.get(s.f)?.title)}`) || [])];
    const v = fixed(s.v), room = only(v.flatMap(x => [...(hall.get(x) || [])])) || only(same.filter(o => !v.length || fixed(o.v).some(x => v.includes(x))).map(o => o.r));
    if (!room) continue;
    s.r = room; n++;
    if (same.some(o => o.r === room && o.v.includes('INFINITY VISION')) && !s.v.includes('INFINITY VISION')) s.v = [...s.v, 'INFINITY VISION'];   // 開眼也沒寫這個
  }
  console.log(`  ${th.name}：用上次官網的廳號補了 ${n}／${mine.length} 場`);
}

const RETRY_GAP = 60e3;
const showDay = () => new Date(Date.now() + (8 - 5) * 3600e3).toISOString().slice(0, 10);   // 台灣的今天，凌晨 5 點換日
let bootP = null;   // 秀泰官網的資料一次就有全台灣，三個區域共用
async function scrapeArea(area) {
  AREA = AREAS[area]; OUT = new URL(`../data/${area}.json`, import.meta.url);
  EN_TITLE.clear();
  console.log(`\n===== ${AREA.name} =====`);
  let prev = null;
  try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}

  const theaters = parseTheaters(await get(`/showtime/${AREA.id}/`)).filter(t => !AREA.exclude.some(n => normName(n) === normName(t.name)));
  if (!theaters.length) throw new Error('找不到任何影城，網頁格式可能改了');
  console.log(`影城 ${theaters.length} 間`);

  const films = new Map();
  const shows = [];
  const failed = [];

  // 要排隊慢慢抓的官網（國賓）先開始，跟開眼同時進行
  const officialQ = theaters.map(th => ({ th, src: Object.entries(OFFICIAL).find(([n]) => normName(n) === normName(th.name))?.[1] })).filter(x => x.src);
  for (const { src } of officialQ) src.start?.();

  // 秀泰官網資料：對應到開眼的影城（用名稱比對）
  let boot = null;
  const stCorp = new Map(), fromSt = new Set();   // fromSt：這次讀到秀泰官網的影城
  try {
    boot = await (bootP ||= getShowtimesBootstrap().catch(e => { bootP = null; throw e; }));
    for (const c of boot.corporations || []) {
      const th = theaters.find(t => stName(t.name) === stName(c.name));
      if (th) stCorp.set(th.id, c.id);
    }
    console.log(`秀泰官網：對應到 ${stCorp.size} 間${AREA.name}影城`);
  } catch (e) {
    console.warn(`秀泰官網讀取失敗，改用開眼：${e.message}`);
  }

  // 先抓開眼（秀泰的留到後面，好讓片名能對應到開眼的電影）
  // 開眼每頁要等 2～3 秒，兩間兩間抓（每頁之後仍會停一下），台北 30 幾間才不會太久
  const later = theaters.filter(th => stCorp.has(th.id));
  const queue = theaters.filter(th => !stCorp.has(th.id));
  const worker = async () => { for (let th; (th = queue.shift());) await oneAtmovies(th); };
  const oneAtmovies = async th => {
    try {
      await scrapeAtmovies(th, films, shows, prev);
    } catch (e) {
      failed.push(th.name);
      console.warn(`✗ ${th.name}：${e.message}`);
      // 抓失敗時沿用上次的資料，避免該影城整個消失
      if (prev) {
        th.site = prev.theaters?.find(x => x.id === th.id)?.site || null;
        for (const s of prev.shows || []) if (s.t === th.id && s.d >= showDay()) {
          shows.push(s);
          const f = prev.films?.find(x => x.id === s.f);
          if (f && !films.has(f.id)) films.set(f.id, f);
        }
      }
    }
  };
  await Promise.all([worker(), worker()]);
  if (!boot) for (const th of theaters) if (/秀泰/.test(th.name)) keepOfficial(th, shows, films, prev);

  for (const th of later) {
    const corpId = stCorp.get(th.id);
    const list = showtimesShows(boot, corpId, th.id, films);
    if (list.length) {
      th.site = `https://www.showtimes.com.tw/events?corpId=${corpId}`;
      th.src = 'showtimes';
      fromSt.add(th.id);
      shows.push(...list);
      const days = {};
      list.forEach(s => { days[s.d] = (days[s.d] || 0) + 1; });
      console.log(`✓ ${th.name}（秀泰官網）：${Object.entries(days).map(([d, n]) => `${d} ${n} 場`).join('、')}`);
      continue;
    }
    // 秀泰官網沒有資料就退回開眼
    await oneAtmovies(th);
    keepOfficial(th, shows, films, prev);
  }

  // 其他有官網來源的影城：官網有公布的日期就用官網的，沒有的日期保留開眼
  // 官網偶爾會有一小段時間連不上：失敗的排到最後再試，還是不行才用開眼
  const akaOf = new Map((await tmdbNames(films.values())).map(([f, t]) => [f.id, t]));
  for (const job of officialQ) {
    const { th, src } = job;
    let raw;
    const old = prev?.theaters?.find(t => t.id === th.id);
    // 第三次離上次失敗至少隔一分鐘
    if (job.tries === 2) await sleep(Math.max(0, job.at + RETRY_GAP - Date.now()));
    try { raw = await src.fn({ old }); }
    catch (e) {
      const tries = (job.tries || 0) + 1, max = /捷徑/.test(src.name) ? 1 : /威秀/.test(src.name) ? 3 : 2;   // 新光讀的是手機存好的檔案，再試也一樣；威秀常常一陣一陣連不上，多試一次
      const last = tries >= max;
      console.warn(`✗ ${th.name}（${src.name}）讀取失敗，${last ? '用開眼' : '等一下再試'}：${e.message}`);
      if (last) keepOfficial(th, shows, films, prev); else officialQ.push({ th, src, tries, at: Date.now() });
      continue;
    }
    const partial = raw.far === false;      // 這次只問了今明兩天（喜樂時代）
    if (raw.far !== undefined) th.farAt = raw.far ? new Date().toISOString() : old.farAt;
    const cutoff = Date.now() - 3 * 3600e3;
    raw = raw.filter(r => {
      const [y, m, d] = r.d.split('-').map(Number);
      const [hh, mm] = r.time.split(':').map(Number);
      return Date.UTC(y, m - 1, d + (hh < 5 ? 1 : 0), hh - 8, mm) > cutoff;
    });
    if (!raw.length) { console.warn(`✗ ${th.name}（${src.name}）沒有場次，用開眼`); keepOfficial(th, shows, films, prev); continue; }

    const atm = shows.filter(s => s.t === th.id);
    // 官網沒標廳名時（keepAtmoviesLabels）：用開眼同一部片、同一時間的標籤補上
    const atmLabel = new Map(atm.map(s => [`${s.f}|${s.time}`, s.v]));
    const asked = new Set(raw.map(r => r.d)), today = showDay();
    const kept = partial ? prev.shows.filter(s => s.t === th.id && s.d > today && !asked.has(s.d)) : [];   // 這次沒問的日期沿用上次的
    const officialDates = new Set([...asked, ...kept.map(s => s.d)]);
    const keep = shows.filter(s => !(s.t === th.id && officialDates.has(s.d)));
    shows.length = 0;
    shows.push(...keep);

    const byTitle = new Map([...[...akaOf].map(([id, t]) => [normTitle(t), id]), ...[...films.values()].map(f => [normTitle(f.title), f.id])]);
    const days = {};
    for (const r of raw) {
      let title = r.title, fid = byTitle.get(normTitle(title));
      setLen(films.get(fid), r.runtime);
      const extra = [];
      if (!fid) {
        const split = splitVariant(title, byTitle);
        if (split) { fid = split.fid; title = split.title || title; extra.push(split.label); }
      }
      if (!fid) {
        fid = 'o' + normTitle(title).slice(0, 40);
        if (!films.has(fid)) films.set(fid, { id: fid, title, runtime: r.runtime || null, rating: null });
        byTitle.set(normTitle(title), fid);
      }
      if (akaOf.has(fid) && normTitle(r.title).startsWith(normTitle(akaOf.get(fid)))) films.get(fid).title = akaOf.get(fid);   // 片名用官網的
      let v = [...new Set([...extra, ...r.labels])];
      if (!v.length && src.keepAtmoviesLabels) v = atmLabel.get(`${fid}|${r.time}`) || [];
      shows.push({ f: fid, t: th.id, d: r.d, time: r.time, v, ...(r.room ? { r: r.room } : {}) });
      days[r.d] = (days[r.d] || 0) + 1;
    }
    for (const s of kept) {
      const f = prev.films.find(x => x.id === s.f);
      if (f && !films.has(f.id)) films.set(f.id, f);
      shows.push(s);
      days[s.d] = (days[s.d] || 0) + 1;
    }
    th.site = src.site;
    th.src = 'official';
    console.log(`✓ ${th.name}（${src.name}）：${Object.entries(days).sort().map(([d, n]) => `${d} ${n} 場`).join('、')}`);
  }

  if (!shows.length) throw new Error('沒有抓到任何場次，不覆寫舊資料');

  // 片名去掉多餘空白（有的來源片名結尾帶 Tab）
  for (const f of films.values()) f.title = String(f.title || '').replace(/\s+/g, ' ').trim();

  // 版本標籤整理：開眼會把好幾個標籤黏在一起（「DolbyVisionAtmos｜INFINITY　VISION」「LUXE-3D」）
  for (const s of shows) s.v = normVersions(s.v);

  // 同一部片在不同來源片名不同（開眼「復仇者聯盟5」、秀泰「復仇者聯盟：末日崛起」）：
  // 用英文片名合併。開眼的英文片名來自評分排程存下的開眼資料（data/ratings.json）。
  // 留開眼的編號（評分資料用得到），片名用官網的（大家比較常用）
  {
    let info = {};
    try { info = JSON.parse(await readFile(RATINGS, 'utf8')).films || {}; } catch {}
    const groups = new Map();
    for (const f of films.values()) {
      const en = EN_TITLE.get(f.id) || enOnly(info[f.id]?.info?.en);
      const k = en && normTitle(en);
      if (k && k.length >= 4) (groups.get(k) || groups.set(k, []).get(k)).push(f);
    }
    const remap = new Map();
    // 片名後面多接的版本說明改成場次標籤（秀泰曾把整部片暫時改名成「…末日崛起 彩蛋版」）
    const tag = (f, labels) => { for (const s of shows) if (s.f === f.id) s.v = [...new Set([...s.v, ...normVersions(labels)])]; };
    const twName = new Map((await tmdbNames(films.values(), true)).map(([f, t]) => [f.id, t]));
    for (const fs of groups.values()) {
      if (fs.length < 2) continue;
      const target = fs.find(f => !/^(st|o)/.test(f.id)) || fs[0];
      console.log(`合併同一部片：${fs.map(f => f.title).join('＝')}`);
      const own = baseTitle(target.title).labels;
      for (const f of fs) {
        if (f === target) continue;
        const b = baseTitle(f.title);
        const more = b.labels.filter(x => !own.includes(x));
        if (more.length) { tag(f, more); f.title = b.base; f.variant = true; }
        remap.set(f.id, target.id);
      }
      const names = fs.filter(f => f !== target && /^(st|o)/.test(f.id));
      const official = names.find(f => !f.variant) || names[0];
      // 官網又在片名後面多接了看不懂的字：用 TMDB 的台灣片名（開眼自己就有寫的不算，例如「進擊的鼓手 4K重映」）
      const t = twName.get(target.id), n = normTitle(t), longer = x => normTitle(x).startsWith(n) && normTitle(x) !== n;
      if (official) target.title = n && longer(official.title) && !longer(target.title) && !SEQUEL.test(normTitle(official.title).slice(n.length)) ? t : official.title;
      for (const f of fs) if (f !== target) { target.runtime ||= f.runtime; target.rating ||= f.rating; }
    }
    // 沒有英文片名可以比對的（威秀、新光等官網）：片名一樣，或只差版本說明，就是同一部
    // 開眼的英文片名前面有時候黏著中文副標：「：全家總動員 The Angry Birds Movie 3」
    const enOf = f => normTitle(EN_TITLE.get(f.id) || enOnly(info[f.id]?.info?.en));
    const used = new Set(shows.map(s => s.f));
    const rest = [...films.values()].filter(f => used.has(f.id) && !remap.has(f.id)).sort((a, b) => /^(st|o)/.test(a.id) - /^(st|o)/.test(b.id));
    // 「(現場直播) 片名: LIVE VIEWING」「片名現場直播」是同一場直播（跟沒寫直播的分開，那可能是之後的電影版）；
    // 「劇場版 片名」有的影城不寫「劇場版」
    const LIVE = /現場直播|LIVE ?VIEWING/gi;
    const nameKey = t => (t.search(LIVE) < 0 ? '' : '直播') + (normTitle(t.replace(LIVE, '').replace(/^\s*(劇場版|電影版)|(劇場版|電影版)\s*$/g, '')) || normTitle(t));
    const aka = new Map((await tmdbNames(rest)).map(([f, t]) => [nameKey(t), f]));
    const byName = new Map();
    for (const f of rest) if (!byName.has(nameKey(f.title))) byName.set(nameKey(f.title), f);
    for (const f of rest) {
      if (!/^(st|o)/.test(f.id)) continue;
      const b = baseTitle(f.title);
      const same = byName.get(nameKey(f.title)), whole = same !== f ? same : aka.get(nameKey(f.title));
      const cut = b.labels.length > 0, base = cut && byName.get(nameKey(b.base)), viaBase = cut && !base && aka.get(nameKey(b.base));
      const g = whole || base || viaBase;
      if (!g || g === f || (enOf(f) && enOf(g) && !enNear(enOf(f), enOf(g)))) continue;
      if (!whole) tag(f, b.labels);
      remap.set(f.id, g.id);
      if (/^(st|o)/.test(g.id) && f.title.length < g.title.length) g.title = f.title;   // 留比較簡潔的寫法
      g.runtime ||= f.runtime; g.rating ||= f.rating;
      console.log(`合併同一部片：${g.title}＝${f.title}`);
      if (same === f && (whole || viaBase)) g.title = whole ? f.title : b.base;   // 靠 TMDB 連起來的：片名用官網的
    }
    for (const s of shows) while (remap.has(s.f)) s.f = remap.get(s.f);
    for (const f of films.values()) delete f.variant;
  }

  for (const th of theaters) if (/秀泰/.test(th.name) && !fromSt.has(th.id)) carryRooms(th, shows, films, prev);

  // 去除重複、排序
  const key = s => `${s.d}|${s.t}|${s.f}|${s.time}|${s.v.join('/')}|${s.r || ''}`;
  const uniq = [...new Map(shows.map(s => [key(s), s])).values()]
    .sort((a, b) => a.d.localeCompare(b.d) || a.time.localeCompare(b.time));
  const usedFilms = new Set(uniq.map(s => s.f));

  // since：這部片最早看到有場次的日期（沿用上次的紀錄）。影城只列還沒開演的場次，
  // 晚上抓的資料裡，今天已經演完的片看起來會像「明天才上映」，靠這個分辨
  const since = new Map();
  for (const f of prev?.films || []) if (f.since) { since.set(f.id, f.since); since.set('t:' + normTitle(f.title), f.since); }
  const firstDate = new Map();
  for (const s of uniq) if (!firstDate.has(s.f) || s.d < firstDate.get(s.f)) firstDate.set(s.f, s.d);
  const withSince = f => {
    const old = since.get(f.id) || since.get('t:' + normTitle(f.title));
    const d = firstDate.get(f.id);
    return { ...f, since: old && old < d ? old : d };
  };

  const content = {
    failed,
    theaters,
    films: [...films.values()].filter(f => usedFilms.has(f.id)).map(withSince),
    shows: uniq,
  };
  // 內容沒變就不改檔案，避免每次排程都產生一個 commit
  if (prev && JSON.stringify({ failed: prev.failed, theaters: prev.theaters, films: prev.films, shows: prev.shows }) === JSON.stringify(content)) {
    console.log('場次沒有變動');
    return;
  }
  const data = {
    area: AREA.name,
    source: '開眼電影網 atmovies.com.tw、各影城官網',
    updated: new Date().toISOString(),
    ...content,
  };
  await mkdir(new URL('.', OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data));
  console.log(`完成：${data.films.length} 部電影、${uniq.length} 場${failed.length ? `，失敗 ${failed.join('、')}` : ''}`);
}

// 一個區域失敗不影響其他區域（舊資料保留）；最後才回報失敗
const want = process.argv.slice(2).filter(k => AREAS[k]);
let bad = 0;
for (const k of want.length ? want : Object.keys(AREAS)) {
  try { await scrapeArea(k); } catch (e) { bad++; console.error(`✗ ${AREAS[k].name}：`, e); }
}
// 各區有場次的影城數、片數：App 選擇區域的選單用（不用把三個區域的場次都下載）
const counts = {};
for (const k of Object.keys(AREAS)) {
  try {
    const d = JSON.parse(await readFile(new URL(`../data/${k}.json`, import.meta.url), 'utf8'));
    counts[k] = { theaters: new Set(d.shows.map(s => s.t)).size, films: d.films.length };
  } catch {}
}
await writeFile(new URL('../data/areas.json', import.meta.url), JSON.stringify(counts) + '\n');
if (bad) process.exit(1);
