'use strict';

// 首頁背景畫在 <html> 上，高度用整個畫面的高度（px）：iOS 主畫面 App 給的視窗高度常會少一截，
// 固定定位的背景只畫到那裡，底下會露出一條黑色；<html> 的背景則會一路畫滿整個畫面
const STANDALONE = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
// 量一個固定定位的小方塊有多高：讀 100lvh 這類只有 CSS 才知道的值
function cssHeight(h) {
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;top:0;left:0;width:1px;height:${h};visibility:hidden;pointer-events:none`;
  document.documentElement.appendChild(d);
  const v = Math.round(d.getBoundingClientRect().height);
  d.remove();
  return v;
}
function setScreenH() {
  const root = document.documentElement.style;
  const ih = innerHeight;
  if (!STANDALONE) { root.setProperty('--sh', ih + 'px'); return; }
  // 主畫面 App 是全螢幕（狀態列透明），但 iOS 給的視窗高度常少一截（約狀態列高度），首頁卡片只排到那裡，底下空一塊黑的：
  //  - 一般 iPhone：剛打開時少 60 左右，點進別頁再回來才正常
  //  - iPhone Duo 展開時：一直少 82，而且「螢幕尺寸」回報的是外螢幕，不能拿來用
  // 用 100lvh（主畫面 App 沒有網址列，等於整個畫面高）和螢幕高度補回來；差太多（iPad 分割畫面等）就照實際高度
  let h = ih;
  // 只有「透明狀態列」（之前加到主畫面的）才補：這時上方安全距離 > 0。v1.52 之後重新加的是淺色狀態列＋黑字，
  // 畫面本來就從狀態列下面開始，100lvh 和螢幕高度都會多算一截，照實際高度就好
  const bar = cssHeight('env(safe-area-inset-top)');
  const portrait = ih >= innerWidth;
  document.documentElement.classList.toggle('sb-dark', bar > 0);
  if (bar || !portrait) {
    const lv = cssHeight('100lvh') || cssHeight('100vh');
    if (lv > h && lv - ih <= 160) h = lv;
    const s = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    if (s > h && s - ih <= 120) h = s;
  }
  root.setProperty('--apph', h + 'px');
  root.setProperty('--vgap', (h - ih) + 'px');            // 少算的那一截：彈出頁面往下補滿
  root.setProperty('--sh', Math.max(screen.height || 0, h) + 'px');
}
setScreenH();
addEventListener('resize', setScreenH);
// 剛打開、從背景切回來、轉向或折疊手機（iPhone Duo）之後，視窗高度可能晚一點才算對：多量幾次
addEventListener('pageshow', setScreenH);
addEventListener('orientationchange', () => setTimeout(setScreenH, 300));
document.addEventListener('visibilitychange', () => { if (!document.hidden) setScreenH(); });
setTimeout(setScreenH, 500);
setTimeout(setScreenH, 1500);

/* ===== 設定 ===== */
const TMDB = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const LS = {
  key: 'movie.tmdbKey',
  rate: 'movie.tmdbMatch', // 有場次的電影 → TMDB 海報、評分（快取）
  boPoster: 'movie.boPoster', // 票房榜上的片名 → TMDB 海報（快取）
  classic: 'movie.classic',   // 歷史經典 IMDb 編號 → TMDB 中文片名、海報（快取）
  share: 'movie.share',       // 分享圖卡上次選的影城
  soon: 'movie.soon',         // 台灣即將上映的清單（快取）
  area: 'movie.area',         // 選擇的區域（taipei／taichung／tainan）
};

/* ===== 區域 ===== */
// 每個區域一個場次檔：data/<代號>.json（scripts/scrape.mjs）。首頁點標題可以換，記在手機裡，整個 App 都跟著變
const AREAS = {
  taipei: { name: '台北', note: '含新北' },
  taichung: { name: '台中' },
  tainan: { name: '台南' },
};
let AREA = (a => AREAS[a] ? a : 'taichung')(localStorage.getItem(LS.area));
const areaName = () => AREAS[AREA].name;

// 首頁五大區
// 線條圖示（index.html 裡的 SVG 圖示組）
const ico = (name, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const VIEWS = {
  home: { get title() { return `${areaName()}電影`; } },
  film: { title: '選電影', img: 'movie' },
  time: { title: '選時段', img: 'time' },
  theater: { title: '選影城', img: 'cinema' },
  hall: { title: '選特殊廳', img: 'special' },
  rating: { title: '選好評', img: 'rating' },
  hot: { title: '選熱門', img: 'hot' },
  soon: { title: '即將上映', img: 'upcoming' },
};

const state = {
  view: 'home',
  th: null,          // 影城區：選中的影城
  slot: 'soon',      // 時段區
  from: 19, to: 23,  // 時段區：自訂
  halls: [],        // 特殊廳區（可多選）
  brands: [],       // 影城區：選中的品牌（可多選）
  hallCat: null,
  minRating: 7,      // 評價區
  hotAll: false,
  hotBy: 'shows',    // 熱門區：shows 這一區的排片數、tmdb TMDB 熱門度
  soonTab: null,     // 即將上映：tw 台灣即將上映、tc 這一區之後才有場次
  soonMonth: null,   // 即將上映：選中的月份 'YYYY-MM'
  detailId: null,
};
const STATE0 = { ...state };   // 換區域時，各頁的選項都回到一開始

/* ===== 工具 ===== */
const $ = (s, el = document) => el.querySelector(s);
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }   // 手機空間滿了就不存，不影響使用
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const today = () => ymd(new Date());
function fmtDate(s) {
  if (!s) return '日期未定';
  const [y, m, d] = s.split('-');
  return `${y}/${+m}/${+d}`;
}
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}
function safeUrl(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; }
}

// App 版本：每次推上去都要加一，並同步更新 version.json；首頁底部會顯示，用來確認手機上開的是不是最新版
const APP_VERSION = '1.68.3';

// 畫面每次重畫都會叫一次各種背景查詢；失敗後要先歇一下，不然沒網路或金鑰錯誤時會不停地查、不停地重畫
const RETRY_GAP = 30e3;
const resting = job => Date.now() - (job.errT || 0) < RETRY_GAP;
const TMDB_DOWN = ['NO_KEY', 'BAD_KEY', 'NETWORK'];   // 這幾種錯誤換哪一部片查都一樣，直接停下來
const MISS_TTL = 7 * 86400e3;                         // TMDB 上找不到、還沒有海報的：一週後再查一次（常常晚點才補上）

/* ===== TMDB ===== */
function getKey() { return (localStorage.getItem(LS.key) || '').trim(); }

async function tmdb(path, params = {}, key = getKey()) {
  if (!key) throw new Error('NO_KEY');
  const url = new URL(TMDB + path);
  for (const [k, v] of Object.entries({ language: 'zh-TW', ...params })) {
    if (v != null && v !== '') url.searchParams.set(k, v);
  }
  const headers = { accept: 'application/json' };
  // 支援兩種金鑰：v4「讀取存取權杖」(eyJ 開頭) 或 v3「API 金鑰」
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  else url.searchParams.set('api_key', key);

  let res;
  try { res = await fetch(url, { headers }); }
  catch { throw new Error('NETWORK'); }
  if (res.status === 401) throw new Error('BAD_KEY');
  if (!res.ok) throw new Error('HTTP_' + res.status);
  return res.json();
}

function errText(e) {
  switch (e.message) {
    case 'NO_KEY': return '尚未設定 TMDB 金鑰';
    case 'NO_INFO': return '這部片的介紹還沒整理好，請晚點再看';
    case 'BAD_KEY': return 'TMDB 金鑰無效';
    case 'NETWORK': return '網路連線失敗，請稍後再試';
    default: return '載入失敗（' + e.message + '）';
  }
}

/* ===== 電影資料：GitHub 先抓好，手機只讀結果 ===== */
// scripts/tmdb.mjs 定時去 TMDB 抓海報、介紹、評分：data/tmdb.json 是總表，data/m/<TMDB 編號>.json 是每部片的介紹，所以手機不用金鑰。
// 還沒抓到的片才用手機上的金鑰（設定裡可以填，不填也沒關係）直接問 TMDB
const TM = { data: null, loading: false, at: 0, wait: true, first: null };     // wait：剛打開，總表還沒讀回來；first：等它讀完
async function loadTmdb() {
  if (!await loadData(TM, 'tmdb.json', 1800e3, 600e3)) return;
  TM.wait = false;
  if (TM.data) applyTmdb();
  if (state.view === 'film') { patchPosters(); renderWhenIdle(); }
  else if (!['t-from', 't-to'].includes(document.activeElement?.id)) render();
  if (!$('#st-sheet').hidden && !['st-th', 'st-lang'].includes(document.activeElement?.id)) renderStSheet();
}
// 影城沒寫片長的片，總表裡有補（rt），才算得出散場時間
function fillLengths() { for (const f of ST.data?.films || []) f.runtime = TM.data?.films[f.id]?.rt || f.runtime; }
// 總表的內容放進各頁原本用的快取（跟手機自己查到的格式一樣），也存在手機裡，下次一打開就有海報
function applyTmdb() {
  const { films, box, classics, soon, m } = TM.data, t = Date.now(), put = (to, from, fn) => { for (const k in from) to[k] = fn(from[k]); };
  put(RT.cache, films, x => x.none ? { none: 1, t } : { id: x.id, v: m[x.id]?.[0] || 0, n: m[x.id]?.[1] || 0, p: x.p, pop: x.pop, g: x.g, ol: x.ol, d: x.d, t });
  put(BOP.cache ||= load(LS.boPoster, {}), box, x => ({ p: x.p || '', id: x.id || 0, at: t }));
  put(CLZ.cache ||= load(LS.classic, {}), classics, x => ({ t: x.t || '', p: x.p || '', id: x.id || 0, at: t }));
  SOON.list = soon.map(x => ({ ...x, cert: x.cert.map(twCert).find(Boolean) || '', ct: t })); SOON.t = t; SOON.error = null;
  saveRates(); save(LS.boPoster, BOP.cache); save(LS.classic, CLZ.cache); saveSoon(); fillLengths();
}
// 一部片的介紹：讀抓好的檔案；沒有這部片才用手機上的金鑰問 TMDB
async function movieInfo(id) {
  if (TM.wait) await TM.first;
  const v = TM.data?.m[id];
  let down = false;
  if (v || !getKey()) {
    for (const u of dataUrls(`m/${id}.json`).reverse()) {      // 介紹很少變，先讀跟 App 放在一起的那份；剛加進來的片才需要讀 raw
      try {
        const r = await fetch(u);
        if (!r.ok) continue;
        const d = await r.json();
        [d.vote_average, d.vote_count] = v || [0, 0];
        d.saved = true;
        return d;
      } catch { down = true; }
    }
  }
  if (!getKey()) throw new Error(down ? 'NETWORK' : 'NO_INFO');
  const d = await tmdb(`/movie/${id}`, {
    append_to_response: 'credits,videos,release_dates',
    include_video_language: 'zh-TW,zh,en,null',
  });
  if (!d.overview) {
    try { const en = await tmdb(`/movie/${id}`, { language: 'en-US' }); d.overview = en.overview; d.overviewEn = true; } catch {}
  }
  return ensureZh(d);
}
// 沒有編號可以打開介紹時的說明。known：總表裡有這部片（查過了，TMDB 沒有）
const noInfo = known => known || getKey() ? 'TMDB 找不到這部片的介紹' : TM.data ? '這部片的介紹還沒整理好' : '電影資料載入不到';
const noDataHTML = () => `<div class="notice">
    <h2>${ico('film')} 電影資料載入不到</h2>
    <p>可能是網路不穩，請稍後再試。</p>
  </div>`;

/* ===== 詳細頁 ===== */
let sheetZ = 50;
// 彈出頁面全部關掉了：後面的頁面可以捲動，疊放順序也從頭算（一直往上加，最後會蓋過選單和提示訊息）
function sheetClosed() {
  if (['#detail', '#st-sheet', '#settings'].some(s => !$(s).hidden)) return;
  document.body.style.overflow = '';
  sheetZ = 50;
}
async function openDetail(id, push = true) {
  state.detailId = id;
  const el = $('#detail');
  el._movie = null;                         // 上一部片的內容不要留著，場次更新時才不會又畫回來
  el.style.zIndex = ++sheetZ;               // 後開的頁蓋在上面（從場次頁點電影介紹）
  el.hidden = false;
  el.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  if (push) navPush({ ...navCur(), detail: id, top: 'detail' });
  el.innerHTML = `${sheetBar('')}<div class="spinner" style="margin-top:120px"></div>`;
  try {
    const d = await movieInfo(id);
    if (state.detailId !== id) return;
    toTraditional(d);
    el.innerHTML = detailHTML(d);
    el._movie = d;
    prepShare();
  } catch (e) {
    if (state.detailId !== id) return;
    el.innerHTML = `${sheetBar('')}<div class="empty" style="margin-top:80px">${esc(errText(e))}</div>`;
  }
}

// 要先查一下才能打開的頁：查詢的時候又點了別的、或已經換頁，晚到的結果就不要再打開
let askN = 0;
function askTicket() {
  const n = ++askN, at = NAV.cur;
  return () => n === askN && NAV.cur === at;
}
// 第八區：電影介紹（這一區場次的片 → 用 TMDB 比對到的那部片開介紹頁）
// fallbackSt：開不出介紹（TMDB 找不到、還沒抓到）時改開這部片的時刻表，不要點了沒反應
async function openFilmInfo(fid, fallbackSt = false) {
  const f = ST.data?.filmById[fid];
  if (!f) return;
  const fail = msg => { toast(fallbackSt ? `${msg}，改開時刻表` : msg); if (fallbackSt) openShowtimes(fid, true, {}); };
  const still = askTicket();
  if (!RT.cache[fid]?.id && TM.wait) { toast('查詢中…'); await TM.first; if (!still()) return; }
  const known = TM.data?.films[fid];
  if (!RT.cache[fid]?.id && !known && getKey()) {
    toast('查詢中…');
    try { RT.cache[fid] = await tmdbMatch(f); saveRates(); }
    catch (e) { if (still()) fail(errText(e)); return; }
    if (!still()) return;
  }
  const id = RT.cache[fid]?.id;
  if (id) openDetail(id); else fail(noInfo(known));
}

// TMDB 的中文常混到簡體（類型、演員、角色名）：類型改用自己的繁中對照表，其他文字轉繁體
function toTraditional(d) {
  const t = window.S2T || (x => x);
  d.title = t(d.title);
  if (d.overview && !d.overviewEn) d.overview = t(d.overview);
  d.genres = (d.genres || []).map(g => ({ ...g, name: GENRES[g.id] || t(g.name) }));
  for (const c of d.credits?.cast || []) { c.name = t(c.name); c.character = t(c.character); }
  for (const c of d.credits?.crew || []) c.name = t(c.name);
  return d;
}

/* 片名優先用中文 */
// TMDB 沒有填台灣中文片名的片，title 會是英文（或日文、韓文原名）：
//  - 華語片：中文其實放在原文片名（original_title），兩個對調
//  - 其他片：改找 TMDB 上其他地區的中文片名（台灣 > 香港 > 中國／新加坡），真的都沒有才顯示原來的
const hasHan = s => /\p{Script=Han}/u.test(s || '');
const isZh = s => hasHan(s) && !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(s);
const zhOk = m => isZh(m.title) || (hasHan(m.title) && m.title !== m.original_title);   // 「…の…」這種台灣片名也算中文
function swapZh(m) {
  if (!zhOk(m) && ['zh', 'cn'].includes(m.original_language) && hasHan(m.original_title)) [m.title, m.original_title] = [m.original_title, m.title];
  return m;
}
const ZHT = new Map();   // TMDB 編號 → 找到的中文片名（沒有就是空字串）
async function findZhTitle(id) {
  if (ZHT.has(id)) return ZHT.get(id);
  const d = await tmdb(`/movie/${id}`, { append_to_response: 'translations,alternative_titles' });
  const tr = (d.translations?.translations || []).filter(x => x.iso_639_1 === 'zh').map(x => [x.iso_3166_1, x.data?.title]);
  const alt = (d.alternative_titles?.titles || []).map(x => [x.iso_3166_1, x.title]);
  const get = (list, c) => list.find(([k, t]) => k === c && isZh(t))?.[1];
  const zh = get(tr, 'TW') || get(alt, 'TW') || get(tr, 'HK') || get(alt, 'HK') || get(tr, 'CN') || get(alt, 'CN') || get(tr, 'SG') || '';
  ZHT.set(id, zh);
  return zh;
}
// 找不到或連不上就維持原來的片名，不影響其他內容
async function ensureZh(m) {
  swapZh(m);
  if (!zhOk(m)) { try { const zh = await findZhTitle(m.id); if (zh) m.title = zh; } catch {} }
  return m;
}

function closeDetail() {
  state.detailId = null;
  const el = $('#detail');
  el.hidden = true;
  el.innerHTML = '';
  el._movie = null;
  sheetClosed();
}

function sheetBar(extra) {
  return `<div class="sheet-bar safe-top">
    <button class="round-btn" data-action="close-detail" aria-label="返回">‹</button>${extra}</div>`;
}

// 電影介紹裡的「評分」：TMDB、IMDb、爛番茄、PTT（都由排程更新；用手機上的金鑰查的片，TMDB 是即時的）
// IMDb／爛番茄還沒分數時：點格子直接開該片的 IMDb 頁、爛番茄搜尋（使用者自己開網頁看）
function extLinks(fid, title) {
  const x = (fid && XR.data?.films?.[fid]) || {};
  const id = x.imdb?.id || x.info?.imdb;
  const q = x.info?.en || title;
  return {
    imdb: id ? `https://www.imdb.com/title/${id}/` : `https://www.imdb.com/find/?q=${encodeURIComponent(q)}`,
    rt: `https://www.rottentomatoes.com/search?search=${encodeURIComponent(q)}`,
    mc: `https://www.metacritic.com/search/${encodeURIComponent(q)}/?category=2`,
  };
}
// 上映 3 天內（或還沒上映）的新片：IMDb 官方資料、OMDb 通常晚 1–2 天才有分數
function isNewRelease(fid) {
  const r = XR.data?.films?.[fid]?.info?.release || ST.data?.filmById[fid]?.since;
  return !!r && (Date.parse(today()) - Date.parse(r)) <= 3 * 86400e3;
}
// 評分人數：12345 → 1.2 萬
const num = n => n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 萬` : n.toLocaleString();
// 近 3 年電影的 IMDb 分數表（scripts/imdb-recent.mjs 每天整理，存成 data/imdb.json）：這一區沒場次的片也查得到 IMDb 分數
const IMT = { data: null, loading: false };
async function loadImdbTable() {
  if (await loadData(IMT, 'imdb.json', Infinity, 3600e3)) patchRateBox();
}
// 介紹頁還開著同一部片：只重畫評分區
function patchRateBox() {
  const box = $('#rate-box');
  if (box && RBOX.d && state.detailId === RBOX.d.id) { box.innerHTML = ratingsBoxHTML(RBOX.d, RBOX.stFilm); prepShare(); }
}
const RBOX = { d: null, stFilm: null, cards: [] };
function ratingsBoxHTML(d, stFilm) {
  Object.assign(RBOX, { d, stFilm });
  let x = stFilm ? XR.data?.films?.[stFilm.id] || {} : {};
  // 不是從這一區場次點進來的（經典榜、票房榜）：用 IMDb 編號找經典榜或評分資料裡的同一部片
  let src = stFilm ? 'st' : '';
  if (!stFilm && d.imdb_id) {
    const c = CL.data?.films.find(f => f.id === d.imdb_id);
    const xf = !c && XR.data?.films && Object.values(XR.data.films).find(f => f.imdb?.id === d.imdb_id);
    if (c) { x = { imdb: { id: c.id, v: c.v, n: c.n, ...(c.tom != null ? { rt: c.tom } : {}), ...(c.mc != null ? { mc: c.mc } : {}) } }; src = 'cl'; }
    else if (xf) { x = xf; src = 'xr'; }
    else if (IMT.data?.r?.[d.imdb_id]) { const [v, n] = IMT.data.r[d.imdb_id]; x = { imdb: { id: d.imdb_id, v, n } }; src = 'imdb'; }
    else if (!IMT.data) loadImdbTable();
  }
  // 這一區沒有場次的片：依台灣上映日判斷是「還沒上映」還是「已經上映過（下檔或這一區沒演）」
  const twr = twRelease(d) || d.release_date || '';
  const released = twr && twr <= today();
  const notTracked = released ? `已上映過，${areaName()}沒有場次・未追蹤` : '上映後才會查';
  // 四種評分都列出來；沒有分數的顯示「—」和原因
  const none = !src ? (d.imdb_id && IMT.loading ? '載入中…' : notTracked) : src === 'cl' ? '尚無評分' : src === 'imdb' ? notTracked : !XR.data ? (XR.loading ? '載入中…' : '評分資料無法載入') : '尚無評分';
  const cards = [
    x.imdb?.v
      ? ['IMDb', x.imdb.v.toFixed(1), 'score imdb', `${num(x.imdb.n || 0)} 人評分${(x.imdb.n || 0) < MIN_VOTES ? '・人數少' : ''}`]
      : ['IMDb', '—', 'na', none],
    d.vote_count > 0
      ? ['TMDB', `<i class="st">★</i> ${d.vote_average.toFixed(1)}`, 'score', `${num(d.vote_count)} 人評分${d.vote_count < MIN_VOTES ? '・人數少' : ''}`]
      : ['TMDB', '—', 'na', '尚無評分'],
    Number.isFinite(x.imdb?.rt)
      ? ['爛番茄', `${ico('tomato', 'tomato')}${x.imdb.rt}%`, `rt ${x.imdb.rt >= 60 ? 'fresh' : 'rotten'}`, x.imdb.rt >= 60 ? '影評：新鮮' : '影評：爛番茄']
      : ['爛番茄', '—', 'na', none],
    Number.isFinite(x.imdb?.mc)
      ? ['Metacritic', `${x.imdb.mc}`, mcClass(x.imdb.mc), '專業影評加權平均（滿分 100）']
      : ['Metacritic', '—', 'na', none],
    x.ptt?.n >= PTT_MIN
      ? ['PTT 好評', `${x.ptt.pct}%`, `ptt ${x.ptt.pct >= 70 ? 'good' : x.ptt.pct < 40 ? 'bad' : ''}`, `好 ${x.ptt.pos}・普 ${x.ptt.neu}・負 ${x.ptt.neg}`]
      : ['PTT 好評', '—', 'na', x.ptt?.n > 0 ? `只有 ${x.ptt.n} 篇心得，不計分` : x.ptt ? '還沒有心得文' : src === 'cl' || src === 'imdb' ? `只查${areaName()}上映中的片` : none],
  ];
  const links = extLinks(stFilm?.id, stFilm ? stFilm.title : (d.original_title || d.title));
  const fresh = stFilm && isNewRelease(stFilm.id);
  if (!stFilm && d.imdb_id) links.imdb = `https://www.imdb.com/title/${d.imdb_id}/`;
  const linkOf = { IMDb: links.imdb, 爛番茄: links.rt, Metacritic: links.mc };
  const upd = src === 'cl' ? `<p class="hint">IMDb、爛番茄、Metacritic 來自歷史經典榜，約兩週更新一次（${fmtUpd(CL.data.updated)}）；TMDB ${d.saved ? '約每月更新' : '為即時資料'}。</p>`
    : src === 'imdb' ? `<p class="hint">IMDb 分數來自 IMDb 官方資料，每天更新（${fmtUpd(IMT.data.updated)}）。這部片${areaName()}目前沒有場次，所以沒有追蹤爛番茄、Metacritic、PTT，空格可以點開該網站查看。</p>`
    : XR.data && src ? `<p class="hint">${d.saved ? 'TMDB、' : ''}IMDb、爛番茄、Metacritic、PTT 每 6 小時更新一次（${fmtUpd(XR.data.updated)}）${d.saved ? '' : '；TMDB 為即時資料'}。</p>` : '';
  RBOX.cards = cards;
  return `<div class="h2">評分</div>
    <div class="rate-grid">${cards.map(([k, v, cls, sub]) => cls === 'na' && linkOf[k]
      ? `<a class="rate-card link" data-action="ext" href="${esc(linkOf[k])}" target="_blank" rel="noopener"><div class="k">${k}</div><div class="v na">—</div><div class="s">${fresh ? '新片，1–2 天內補上' : sub}&nbsp;›</div></a>`
      : `<div class="rate-card"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${sub}</div></div>`).join('')}</div>${upd}`;
}
function detailHTML(d) {
  const twDate = twRelease(d), relDate = twDate || d.release_date;
  const videos = (d.videos?.results || []).filter(v => v.site === 'YouTube');
  // 官方預告片：中文優先，沒有就英文，再沒有就任何預告
  const tr = videos.filter(v => v.type === 'Trailer').sort((a, b) => (b.official ? 1 : 0) - (a.official ? 1 : 0));
  // 只用中文版：台灣 > 香港 > 中國 > 其他中文；TMDB 沒有中文預告就改開 YouTube 搜尋（台灣片商多有中文字幕版）
  const zh = [...tr, ...videos.filter(v => v.type === 'Teaser')].filter(v => v.iso_639_1 === 'zh');
  const trailer = ['TW', 'HK', 'CN'].map(c => zh.find(v => v.iso_3166_1 === c)).find(Boolean) || zh[0];
  const trailerUrl = trailer ? `https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${d.title} 官方預告`)}`;
  const langs = [langOf(d.original_language), ...(d.spoken_languages || []).filter(l => l.iso_639_1 !== 'xx').map(l => langOf(l.iso_639_1))];
  const langText = [...new Set(langs.filter(Boolean))].join('、');
  const cast = (d.credits?.cast || []).slice(0, 15);
  const directors = (d.credits?.crew || []).filter(c => c.job === 'Director').map(c => c.name);
  const google = 'https://www.google.com/search?q=' + encodeURIComponent(`${d.title} 電影 場次 時刻表`);
  const stFilm = matchShowtimeFilm(d), soonF = soonInfo({ ...d, im: d.imdb_id });
  // 片長跟分級：影城的場次資料 → 開眼近期上映 → TMDB（片長常差個十幾分鐘；分級換成台灣的寫法）
  const mins = stFilm?.runtime || soonF?.runtime || d.runtime;
  const runtime = mins ? `${Math.floor(mins / 60) ? Math.floor(mins / 60) + ' 小時 ' : ''}${mins % 60} 分` : '';
  const rawCert = twReleases(d).find(x => x.certification)?.certification || '';
  const cert = stFilm?.rating || soonF?.rating || twCert(rawCert) || rawCert;
  const stCount = stFilm ? upcomingShows(stFilm.id).length : 0;
  const stRow = !ST.data
    ? `<div class="row"><div class="grow"><div class="t">${areaName()}場次</div><div class="s">${ST.loading ? '場次資料載入中…' : '場次資料無法載入'}</div></div></div>`
    : stFilm
      ? `<button class="row st-link" data-action="open-st" data-film="${esc(stFilm.id)}">
          <div class="grow"><div class="t">${ico('clock')} ${areaName()}全部場次</div><div class="s">${stCount ? `接下來還有 ${stCount} 場，依時間排列` : '今天的場次都已開演'}</div></div><span>›</span></button>`
      : `<div class="row"><div class="grow"><div class="t" style="color:var(--sub)">${areaName()}場次</div><div class="s">目前${areaName()}沒有這部片的場次</div></div></div>`;

  const meta = [
    relDate ? `<span>${fmtDate(relDate)}</span>` : '',
    runtime ? `<span>${runtime}</span>` : '',
    cert ? `<span class="pill">${esc(cert)}</span>` : '',
    d.vote_average ? `<span class="score"><i class="st">★</i> ${d.vote_average.toFixed(1)}</span>` : '',
  ].filter(Boolean).join('');

  // 分享圖卡要用的內容（評分和場次在按下去的當下再取）
  const tD = relDate && new Date(relDate + 'T00:00:00');
  SC.info = {
    id: d.id, fid: stFilm?.id || null, poster: d.poster_path || '', title: d.title, orig: d.original_title && d.original_title !== d.title ? d.original_title : '',
    pills: [cert, runtime, langOf(d.original_language), ...(d.genres || []).slice(0, 2).map(g => g.name)].filter(Boolean),
    date: tD ? `${tD.getFullYear() === new Date().getFullYear() ? '' : tD.getFullYear() + '/'}${tD.getMonth() + 1}/${tD.getDate()}（${WEEK[tD.getDay()]}）${twDate ? '台灣' : ''}上映` : '',
    director: directors.slice(0, 2).join('、'), cast: cast.slice(0, 3).map(c => c.name).join('、'), overview: d.overview || '',
  };
  return `${sheetBar(`<button class="round-btn" data-action="share-film" aria-label="分享">${ico('share')}</button>`)}
    <div class="backdrop" style="${d.backdrop_path ? `background-image:url('${IMG}w780${esc(d.backdrop_path)}')` : ''}"></div>
    <div class="sheet-body">
      <div class="d-head">
        <div class="poster">${d.poster_path ? `<img src="${IMG}w342${esc(d.poster_path)}" alt="">` : `<div class="noimg">無海報</div>`}</div>
        <div class="info">
          <h2 class="d-title">${esc(d.title)}</h2>
          ${d.original_title && d.original_title !== d.title ? `<div class="d-orig">${esc(d.original_title)}</div>` : ''}
          <div class="d-meta">${meta}</div>
        </div>
      </div>
      ${d.genres?.length ? `<div class="genres">${d.genres.map(g => `<span>${esc(g.name)}</span>`).join('')}</div>` : ''}
      <div class="actions">
        <a class="btn" href="#showtimes" data-action="scroll-showtimes">${ico('ticket')} ${areaName()}場次</a>
        <a class="btn secondary" href="${trailerUrl}" target="_blank" rel="noopener">${ico('play')} ${trailer ? '官方預告片' : '搜尋中文預告'}</a>
        <a class="btn secondary" href="https://www.threads.com/search?q=${encodeURIComponent(`${d.title} 心得`)}&serp_type=default" target="_blank" rel="noopener">${ico('chat')} Threads 心得</a>
        <a class="btn secondary" href="https://www.ptt.cc/bbs/movie/search?q=${encodeURIComponent(d.title.split(/[：:]/)[0].trim() || d.title)}" target="_blank" rel="noopener">${ico('note')} PTT 心得</a>
      </div>

      <div id="rate-box">${ratingsBoxHTML(d, stFilm)}</div>

      ${d.overview ? `<div class="h2">劇情簡介</div>
      <div class="overview">${esc(d.overview)}</div>
      ${d.overviewEn ? '<p class="hint">（尚無中文簡介，顯示英文版本）</p>' : ''}` : ''}

      ${(() => {
        const rows = [
          ['語言', langText], ['片長', runtime], ['台灣上映', twDate ? fmtDate(twDate) : ''],
          ['級別', cert], ['導演', directors.join('、')],
          ['主要演員', cast.slice(0, 5).map(c => c.name).join('、')],
        ].filter(([, v]) => v);
        return rows.length ? `<div class="h2">電影資訊</div><div class="list info-list">${rows.map(([k, v]) => `<div class="row"><div class="k">${k}</div><div class="grow">${esc(v)}</div></div>`).join('')}</div>` : '';
      })()}

      ${cast.length ? `<div class="h2">演員</div><div class="cast">${cast.map(c => `<div class="p">
          <div class="ph" style="${c.profile_path ? `background-image:url('${IMG}w185${esc(c.profile_path)}')` : ''}">${c.profile_path ? '' : ico('user')}</div>
          <div class="n">${esc(c.name)}</div><div class="r">${esc(c.character || '')}</div></div>`).join('')}</div>` : ''}

      <div class="h2" id="showtimes">查場次</div>
      <div class="list">
        ${stRow}
        <a class="row" href="${google}" target="_blank" rel="noopener">
          <div class="grow"><div class="t" style="color:var(--text)">Google 搜尋場次</div><div class="s">${esc(d.title)} 場次 時刻表</div></div><span>›</span></a>
      </div>

      <p class="credit">電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </div>`;
}


/* ----- 分享圖卡：把電影介紹畫成一張圖，用系統的分享選單傳出去 ----- */
// 傳圖：對方在聊天裡直接看得到，不用打開 App。
// 打開介紹頁後先在背景畫好，按分享就能馬上叫出選單（iPhone 規定要在點下去的當下叫）
// 這部片在這一區有場次時，先選要放哪幾間影城、哪種廳（全放會長到看不清楚）；選過的會記住，下次直接打勾
const SC = { info: null, key: '', blob: null, timer: 0, busy: false, date: null, wish: {}, sel: {}, selKey: '', saved: load(LS.share, {}), img: new Map() };
const SC_PER = 8, SC_ROOM = 9000;      // 一行幾個時間；場次區最多多高（手機的畫布有大小限制）
const PLAIN_HALL = '一般廳';
const plainText = h => String(h).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/★/g, '').trim();
// 這部片在這一區某一天還沒開演的場次，照影城、廳別分好：選單上選的日期，沒選過就用頁面上的日期，那天沒有就找最近有場次的
function shareAll(fid) {
  const up = fid ? upcomingShows(fid) : [];
  if (!up.length) return null;
  const dates = [...new Set(up.map(s => s.d))].sort(), date = [SC.date, pageDate()].find(d => dates.includes(d)) || dates[0];
  const by = new Map();
  for (const s of up) if (s.d === date) { if (!by.has(s.t)) by.set(s.t, []); by.get(s.t).push(s); }
  const pick = sharePick(fid), saved = SC.saved[AREA] || {};
  const ths = [...by.entries()].map(([t, list]) => {
    list.sort((a, b) => a.start - b.start);
    const g = new Map();
    for (const s of list) { const k = showHalls(s).join('・') || PLAIN_HALL; if (!g.has(k)) g.set(k, []); g.get(k).push(s.time + (showLang(s) === '國語' ? '國' : '')); }
    const halls = [...g.entries()].map(([k, times]) => ({ k, times: [...new Set(times)] })).sort((a, b) => (b.k === PLAIN_HALL) - (a.k === PLAIN_HALL));
    return { id: t, name: ST.data.theaterById[t]?.name || t, n: list.length, from: list[0].time, to: list[list.length - 1].time, halls, top: t === pick ? 2 : saved[t] ? 1 : 0 };
  }).sort((a, b) => b.top - a.top || b.n - a.n);
  return { date, dates, ths, upd: ST.data.updated };
}
// 正在看的那間影城（時刻表的篩選，或從「選影城」點進來）
const sharePick = fid => (ST.filmId === fid && ST.th !== 'all' && ST.th) || (state.view === 'theater' && state.th) || null;
// 一開始打勾的：正在看的那間；沒有的話用上次選的（'*'＝整間都選）
// wish 是想要的（換日期也留著），sel 是那一天真的有的
function shareInit(all) {
  const pick = sharePick(SC.info.fid), key = [AREA, SC.info.fid, pick].join('|');   // 換一間影城進來看同一部片，也要重新打勾
  if (SC.selKey !== key) {
    SC.selKey = key;
    SC.wish = pick && all.ths.some(t => t.id === pick) ? { [pick]: '*' } : { ...(SC.saved[AREA] || {}) };
  }
  SC.sel = {};
  for (const t of all.ths) {
    const v = SC.wish[t.id], ks = v ? t.halls.map(h => h.k).filter(k => v === '*' || v.includes(k)) : [];
    if (ks.length) SC.sel[t.id] = ks;
  }
}
// 圖卡要放的場次：只留打勾的
function shareShows(fid) {
  const all = shareAll(fid);
  if (!all) return null;
  shareInit(all);
  const pickd = all.ths.filter(t => SC.sel[t.id]).map(t => ({ name: t.name, halls: t.halls.filter(h => SC.sel[t.id].includes(h.k)) })).filter(t => t.halls.length);
  if (!pickd.length) return null;
  const ths = [], any = f => ths.some(t => t.halls.some(h => h.times.some(f)));
  let h = 0;
  for (const t of pickd) { h += 90 + t.halls.reduce((n, x) => n + Math.ceil(x.times.length / 5) * 48 + 8, 0); if (h > SC_ROOM && ths.length) break; ths.push(t); }
  return { date: all.date, ths, more: pickd.length - ths.length, dub: any(x => x.endsWith('國')), late: any(x => x < '05:00'), upd: all.upd };
}
function shareData() {
  if (!SC.info) return null;
  return { ...SC.info, area: areaName(), rates: (RBOX.cards || []).filter(c => c[2] !== 'na').map(([k, v]) => [k, plainText(v)]), st: shareShows(SC.info.fid) };
}
const loadImg = (src, cors) => new Promise(r => {
  const i = new Image();
  const t = setTimeout(() => r(null), 8000);
  if (cors) i.crossOrigin = 'anonymous';
  i.onload = () => { clearTimeout(t); r(i); };
  i.onerror = () => { clearTimeout(t); r(null); };
  i.src = src;
});
// 海報、App 圖示：選場次的時候先抓好，按分享才不用等；抓失敗的下次再試
function shareImgs(p) {
  const get = (src, cors) => {
    if (!SC.img.has(src)) SC.img.set(src, loadImg(src, cors).then(i => { if (!i) SC.img.delete(src); return i; }));
    return SC.img.get(src);
  };
  if (SC.img.size > 6) SC.img.clear();
  return Promise.all([p ? get(`${IMG}w500${p}`, true) : null, get('icon-192.png')]);
}
async function drawShareCard(x) {
  const W = 1080, P = 52, IW = W - P * 2;
  const font = (w, s) => `${w} ${s}px -apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", "Noto Sans CJK TC", sans-serif`;
  // w500 只有這裡用：TMDB 只對帶 crossorigin 的請求給授權，跟頁面上的海報用同一個網址會讀到快取裡沒授權的那份，圖就畫不出來
  const [poster, logo] = await shareImgs(x.poster);
  const cv = document.createElement('canvas');
  cv.width = W;
  let g = cv.getContext('2d');
  // 斷行：中文一個字一個字、英文一個詞一個詞，標點不放在行首；超過 max 行就收尾加「…」
  const wrap = (s, w, max, names) => {
    const tk = String(s).replace(/\s+/g, ' ').match(names ? /[^、]+、?/g : /[A-Za-z0-9\u00C0-\u024F'’.,\-]+ ?|./gu) || [];
    const lines = ['']; let i = 0;
    for (; i < tk.length; i++) {
      const cur = lines[lines.length - 1];
      if (!cur || g.measureText(cur + tk[i].trimEnd()).width <= w || /^[，。、！？；：」』）》〉…,.!?;:)]/.test(tk[i]) && g.measureText(cur).width <= w) lines[lines.length - 1] = cur + tk[i];
      else if (lines.length < max) lines.push(tk[i].trimStart());
      else break;
    }
    if (i < tk.length) { let l = lines[lines.length - 1].trimEnd(); while (l && g.measureText(l + '…').width > w) l = l.slice(0, -1); lines[lines.length - 1] = l + '…'; }
    return lines.map(l => { while (l.length > 1 && g.measureText(l).width > w + 34) l = l.slice(0, -1); return l.trimEnd(); });
  };
  const box = (a, b, w, h, r) => { g.beginPath(); g.moveTo(a + r, b); g.arcTo(a + w, b, a + w, b + h, r); g.arcTo(a + w, b + h, a, b + h, r); g.arcTo(a, b + h, a, b, r); g.arcTo(a, b, a + w, b, r); g.closePath(); };
  const shadow = (c, blur, y) => { g.shadowColor = c; g.shadowBlur = blur; g.shadowOffsetY = y; };
  const panel = (y, h) => { shadow('rgba(20,20,30,.07)', 18, 4); g.fillStyle = '#fff'; box(P, y, IW, h, 38); g.fill(); shadow('transparent', 0, 0); };
  // 畫兩次：第一次只量高度，第二次才真的畫
  const paint = () => {
    const text = (s, a, b, f, c) => { g.font = f; g.fillStyle = c; g.fillText(s, a, b); };
    g.textBaseline = 'alphabetic';
    // 海報
    const pw = 392, ph = 572, tx = P + pw + 40, tw = W - P - tx;
    shadow('rgba(20,20,30,.24)', 46, 18); g.fillStyle = '#e4e4e7'; box(P, P, pw, ph, 38); g.fill(); shadow('transparent', 0, 0);
    if (poster) {
      const k = Math.max(pw / poster.width, ph / poster.height), sw = pw / k, sh = ph / k;
      g.save(); box(P, P, pw, ph, 38); g.clip(); g.drawImage(poster, (poster.width - sw) / 2, (poster.height - sh) / 2, sw, sh, P, P, pw, ph); g.restore();
    } else { g.textAlign = 'center'; text('無海報', P + pw / 2, P + ph / 2, font(600, 32), '#a0a0a6'); g.textAlign = 'left'; }
    // 片名、原名
    let y = P + 8, fs = 66;
    g.font = font(700, fs);
    let t = wrap(x.title, tw, 9);
    if (t.length > 2) { fs = 50; g.font = font(700, fs); t = wrap(x.title, tw, 4); }
    for (const l of t) { y += fs * 1.2; text(l, tx, y - fs * .18, font(700, fs), '#111'); }
    if (x.orig) { g.font = font(400, 32); for (const l of wrap(x.orig, tw, 2)) { y += 42; text(l, tx, y - 2, font(400, 32), '#77777c'); } }
    y += 24;
    // 分級、片長、語言、類型
    g.font = font(600, 29);
    let a = tx;
    for (const p of x.pills) {
      const w = g.measureText(p).width + 38;
      if (a > tx && a + w > W - P) { a = tx; y += 64; }
      g.fillStyle = '#e4e4e7'; box(a, y, w, 52, 16); g.fill(); text(p, a + 19, y + 37, font(600, 29), '#1c1c1e'); a += w + 13;
    }
    if (x.pills.length) y += 76;
    if (x.date) { y += 34; text(x.date, tx, y, font(700, 34), '#111'); y += 14; }
    for (const [k, v, max] of [['導演', x.director, 1], ['主演', x.cast, 2]]) if (v) {
      g.font = font(400, 29);
      wrap(v, tw - 84, max, v.split('、').every(n => g.measureText(n + '、').width <= tw - 84)).forEach((l, i) => { y += 42; if (!i) text(k, tx, y, font(400, 29), '#88888d'); text(l, tx + 84, y, font(400, 29), '#3c3c40'); });
    }
    y = Math.max(P + ph, y) + 40;
    // 評分：有分數的才列
    if (x.rates.length) {
      const n = x.rates.length, gap = 16, w = (IW - gap * (n - 1)) / n;
      x.rates.forEach(([k, v], i) => {
        const l = P + i * (w + gap);
        shadow('rgba(20,20,30,.07)', 18, 4); g.fillStyle = '#fff'; box(l, y, w, 140, 34); g.fill(); shadow('transparent', 0, 0);
        text(k, l + 24, y + 47, font(400, 26), '#77777c'); text(v, l + 24, y + 108, font(700, 50), '#111');
      });
      y += 140 + 22;
    }
    // 劇情簡介
    if (x.overview) {
      g.font = font(400, 31);
      const ls = wrap(x.overview, IW - 72, 5), h = 88 + ls.length * 51 + 20;
      panel(y, h); text('劇情簡介', P + 36, y + 60, font(700, 31), '#111');
      ls.forEach((l, i) => text(l, P + 36, y + 113 + i * 51, font(400, 31), '#1c1c1e'));
      y += h + 22;
    }
    // 當天場次
    if (x.st) {
      const [, m, d] = x.st.date.split('-'), wd = WEEK[new Date(x.st.date + 'T00:00:00').getDay()];
      g.font = font(500, 33);
      const step = 107;
      // 每間影城：片名下面一種廳一組，左邊廳別、右邊時間；只有一般廳就不寫廳別
      const rows = x.st.ths.map(th => {
        const lab = th.halls.length > 1 || th.halls[0].k !== PLAIN_HALL;
        g.font = font(600, 26);
        const off = lab ? Math.min(4, Math.ceil((Math.max(...th.halls.map(h => g.measureText(h.k).width)) + 22) / step)) : 0, per = SC_PER - off;
        const gs = th.halls.map(h => ({ k: lab ? wrap(h.k, off * step - 16, 1)[0] : '', ls: Array.from({ length: Math.ceil(h.times.length / per) }, (_, i) => h.times.slice(i * per, i * per + per)) }));
        return { th, off, gs, h: 58 + gs.reduce((n, q) => n + q.ls.length * 48 + 8, 0) + 16 };
      });
      const foot = [[x.st.more > 0 ? `還有 ${x.st.more} 間影城有場次` : '', x.st.late ? '00:00 以後的是隔天凌晨' : ''].filter(Boolean).join('　'), x.st.dub ? '時間後面有「國」的是國語版' : ''].filter(Boolean);
      const h = 96 + rows.reduce((s, r) => s + r.h, 0) + (foot.length ? 8 + foot.length * 40 : 0) + 8;
      panel(y, h);
      text(`${x.area}場次　${+m}/${+d}（${wd}）`, P + 36, y + 62, font(700, 35), '#111');
      if (x.st.upd) { g.textAlign = 'right'; const u = new Date(x.st.upd); text(`${u.getMonth() + 1}/${u.getDate()} ${hhmm(+u)} 更新`, W - P - 36, y + 60, font(400, 25), '#9a9a9f'); g.textAlign = 'left'; }
      let b = y + 96;
      for (const { th, off, gs, h: rh } of rows) {
        g.fillStyle = '#ececee'; g.fillRect(P + 36, b - 6, IW - 72, 2);
        text(th.name, P + 36, b + 42, font(600, 31), '#111');
        let c = b + 58;
        for (const { k, ls } of gs) {
          if (k) text(k, P + 36, c + 33, font(600, 26), k === PLAIN_HALL ? '#77777c' : '#8a6a1c');
          for (const l of ls) {
            l.forEach((s, j) => {
              const z = s.endsWith('國'), v = z ? s.slice(0, -1) : s, X = P + 36 + (off + j) * step;
              text(v, X, c + 34, font(500, 33), '#2c2c2f');
              if (z) { const q = g.measureText(v).width; text('國', X + 2 + q, c + 34, font(500, 18), '#77777c'); }
            });
            c += 48;
          }
          c += 8;
        }
        b += rh;
      }
      foot.forEach((l, i) => text(l, P + 36, b + 28 + i * 40, font(400, 26), '#77777c'));
      y += h + 22;
    }
    // 頁尾
    y += 12;
    if (logo) { g.save(); box(P, y, 48, 48, 12); g.clip(); g.drawImage(logo, P, y, 48, 48); g.restore(); }
    text('電影查詢', P + 62, y + 34, font(500, 26), '#77777c');
    g.textAlign = 'right';
    text(x.st ? '電影資料來自 TMDB，場次以各影城官網為準' : '電影資料來自 TMDB', W - P, y + 34, font(400, 24), '#9a9a9f');
    g.textAlign = 'left';
    return Math.ceil(y + 48 + 40);
  };
  cv.height = 10;
  const h = paint();
  cv.height = h;                      // 改高度會清空畫布
  g = cv.getContext('2d');
  g.fillStyle = '#f3f3f2'; g.fillRect(0, 0, W, h);
  paint();
  return new Promise(r => cv.toBlob(r, 'image/jpeg', .92));
}
async function buildShare() {
  const x = shareData();
  if (!x) return null;
  const key = JSON.stringify(x);
  if (SC.key === key && SC.blob) return SC.blob;
  const blob = await drawShareCard(x);
  SC.key = key; SC.blob = blob;
  return blob;
}
function prepShare() {
  clearTimeout(SC.timer);
  // 沒有場次可選的片按了就直接分享，要先畫好；有場次的等選好再畫
  if (navigator.canShare) SC.timer = setTimeout(() => { if (state.detailId != null && SC.info?.id === state.detailId && (shareOpen() || !shareAll(SC.info.fid))) buildShare().catch(() => {}); }, shareOpen() ? 250 : 900);
}
/* 選要放的場次：從下面滑出來的選單 */
const shareOpen = () => $('#share-sheet').classList.contains('show');
let shareTimer = null;
function renderShareSheet() {
  const all = shareAll(SC.info?.fid);
  if (!all) return;
  shareInit(all);
  const el = $('#share-sheet'), on = all.ths.filter(t => SC.sel[t.id]);
  const n = on.reduce((c, t) => c + t.halls.filter(h => SC.sel[t.id].includes(h.k)).reduce((a, h) => a + h.times.length, 0), 0);
  const ck = '<span class="sh-ck"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>';
  const html = `<div class="area-mask" data-action="share-close"></div>
    <div class="area-panel" role="dialog" aria-modal="true" aria-label="選擇要分享的場次">
      <span class="area-grab" aria-hidden="true"></span>
      <h2>要放哪些場次<small>${areaName()}</small></h2>
      <div class="chips sh-dates">${all.dates.map(d => `<button class="chip ${d === all.date ? 'on' : ''}" data-action="share-date" data-date="${d}" aria-pressed="${d === all.date}">${dateLabel(d)}</button>`).join('')}</div>
      <div class="sh-list">${all.ths.map(t => { const s = SC.sel[t.id] || [];
        return `<div class="sh-row ${s.length ? 'on' : ''}">
          <button class="sh-th" data-action="share-th" data-th="${esc(t.id)}" aria-pressed="${!!s.length}">${ck}<span class="grow"><b>${esc(t.name)}</b><small>${t.n} 場・${t.from === t.to ? t.from : `${t.from}–${t.to}`}${t.halls.length === 1 && t.halls[0].k !== PLAIN_HALL ? `・${esc(t.halls[0].k)}` : ''}</small></span></button>
          ${t.halls.length > 1 ? `<div class="sh-halls">${t.halls.map(h => `<button class="chip ${s.includes(h.k) ? 'on' : ''}" data-action="share-hall" data-th="${esc(t.id)}" data-hall="${esc(h.k)}" aria-pressed="${s.includes(h.k)}">${esc(h.k)} <span class="n">${h.times.length}</span></button>`).join('')}</div>` : ''}
        </div>`; }).join('')}</div>
      <button class="btn sh-go" data-action="share-go">${ico('share')} ${on.length ? `分享 ${on.length} 間影城・${n} 場` : '分享，不放場次'}</button>
    </div>`;
  const panel = $('.area-panel', el);
  if (!panel) { el.innerHTML = html; return; }
  const h0 = panel.offsetHeight;
  patchHTML(el, html);
  panel.style.minHeight = `min(${h0}px, 82%)`;      // 換到影城比較少的日期時，選單不要忽高忽低（轉向、折疊後也不能比畫面高）
}
function openShare() {
  const el = $('#share-sheet');
  if (shareOpen() || !SC.info) return;
  navPush({ ...navCur(), share: 1 });
  clearTimeout(shareTimer);
  el.hidden = false; el.innerHTML = '';
  SC.date = null;                 // 每次打開都從頁面上的日期開始
  renderShareSheet();
  el.offsetHeight;
  const dc = $('.sh-dates', el), dn = $('.sh-dates .on', el);
  if (dn) dc.scrollLeft = dn.offsetLeft - dc.offsetLeft - 14;
  el.classList.add('show');
  shareImgs(SC.info.poster);
  prepShare();
}
function closeShare() {
  const el = $('#share-sheet');
  if (!shareOpen()) return;
  el.classList.remove('show', 'drag');
  $('.area-panel', el).style.transform = $('.area-mask', el).style.opacity = '';
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 320);
}
function backShare() {
  if (!shareOpen()) return;
  const pushed = navCur().share;
  closeShare();
  if (pushed) goBack();
}
function sharePickDate(d) {
  SC.date = d;
  renderShareSheet();
  $('#share-sheet .sh-list').scrollTop = 0;
  prepShare();
}
// 點影城＝整間選或不選；點廳別＝只切換那一種廳
function shareToggle(t, hall) {
  const th = shareAll(SC.info?.fid)?.ths.find(x => x.id === t);
  if (!th) return;
  const cur = SC.sel[t] || [];
  const next = hall ? (cur.includes(hall) ? cur.filter(k => k !== hall) : [...cur, hall]) : cur.length ? [] : th.halls.map(h => h.k);
  if (next.length) SC.wish[t] = next.length === th.halls.length ? '*' : next; else delete SC.wish[t];
  renderShareSheet();
  prepShare();
}
// 記住這一區選了哪些：這部片沒有場次的影城、沒有那種廳的，維持原樣，不會因為分享別部片就被忘掉
function shareRemember() {
  const all = shareAll(SC.info.fid);
  if (!all) return;
  const m = { ...(SC.saved[AREA] || {}) };
  for (const t of all.ths) { const s = SC.sel[t.id], o = m[t.id]; if (!s) { if (o === '*' || t.halls.some(h => o?.includes(h.k))) delete m[t.id]; } else m[t.id] = s.length === t.halls.length ? '*' : s; }
  SC.saved = { ...SC.saved, [AREA]: m };
  save(LS.share, SC.saved);
}
async function shareFilm() {
  if (SC.busy || !SC.info) return;
  if (!shareOpen() && shareAll(SC.info.fid)) return openShare();
  SC.busy = true;
  clearTimeout(SC.timer);
  try {
    const blob = await buildShare();
    if (!blob) throw new Error('no image');
    const file = new File([blob], `${SC.info.title.replace(/[\\/:*?"<>|]/g, ' ')}.jpg`, { type: 'image/jpeg' });
    if (shareOpen()) shareRemember();
    SC.busy = false;                  // 圖畫好了就放開：有的 iOS 版本分享完不會回報，一直等的話按鈕會變成按了沒反應
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {                            // 電腦瀏覽器沒有分享選單：直接下載
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10e3);
      toast('已下載圖卡');
    }
    backShare();
  } catch (e) {
    if (e.name === 'NotAllowedError') toast('圖卡做好了，再點一次分享');
    else if (!['AbortError', 'InvalidStateError'].includes(e.name)) toast('圖卡做不出來，請再試一次');   // 取消，或分享選單已經開著
  }
  SC.busy = false;
}


/* ===== 場次 ===== */
// 資料由 GitHub Actions 每兩小時從各影城官網與開眼電影網抓取，每個區域存一個檔（data/taichung.json…）
const ST = {
  data: null, loading: false, error: null, fetchedAt: 0,
  req: 0, kept: {},      // kept：這次打開 App 已經抓過的區域，換回來時直接顯示
  date: null, query: '',
  filmId: null, ver: 'all', th: 'all', lang: 'all', showStarted: false,
};
const WEEK = '日一二三四五六';

// data/ 裡的檔案網址
function dataUrls(file) {
  const urls = [];
  const h = location.hostname;
  // 放在 GitHub Pages 時優先讀 raw 檔，資料一更新就拿得到，不用等 Pages 重新部署
  if (h.endsWith('.github.io')) {
    const owner = h.split('.')[0];
    const repo = location.pathname.split('/')[1];
    if (repo) urls.push(`https://raw.githubusercontent.com/${owner}/${repo}/main/data/${file}`);
  }
  urls.push(`data/${file}`);
  return urls;
}

// 抓一個小資料檔（評分、票房、經典榜…）放進 box.data：超過 ttl 才重抓，抓不到先歇一下；真的有去抓才回傳 true。
// bust：網址上的時間參數多久換一次（繞過快取）
async function loadData(box, file, ttl, bust) {
  if (box.loading || resting(box) || (box.data && Date.now() - box.at < ttl)) return false;
  box.loading = true; box.errT = Date.now();
  for (const u of dataUrls(file)) {
    try {
      const res = await fetch(`${u}?t=${Math.floor(Date.now() / bust)}`, { cache: 'no-store' });
      if (!res.ok) continue;
      box.data = await res.json(); box.at = Date.now(); box.errT = 0;
      break;
    } catch {}
  }
  box.loading = false;
  return true;
}

// 抓一個區域的場次，存進 ST.kept；同一區正在抓就等同一次
const FETCHING = {};
const AREA_FRESH = 30 * 60 * 1000;
function fetchArea(area) {
  return FETCHING[area] ||= (async () => {
    let data = null, lastErr = null;
    for (const u of dataUrls(`${area}.json`)) {
      try {
        const res = await fetch(`${u}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP_' + res.status);
        data = await res.json();
        break;
      } catch (e) { lastErr = e; }
    }
    if (!data) throw lastErr || new Error('NETWORK');
    indexShowtimes(data);
    return ST.kept[area] = { data, at: Date.now() };
  })().finally(() => { delete FETCHING[area]; });
}

async function loadShowtimes(manual = false) {
  if (ST.loading) return;
  const area = AREA, req = ++ST.req;   // 抓到一半換了區域：舊的結果不要
  ST.loading = true; ST.error = null;
  render();
  try {
    const { data, at } = await fetchArea(area);
    if (req !== ST.req) return;
    ST.data = data; fillLengths();
    ST.fetchedAt = at;
    if (manual) toast('場次已更新');
  } catch (e) {
    if (req !== ST.req) return;
    ST.error = e;
    if (manual) toast('更新失敗，請稍後再試');
  } finally {
    if (req !== ST.req) return;
    ST.loading = false;
    render();
    if (!$('#st-sheet').hidden) renderStSheet();
    const det = $('#detail');
    if (!det.hidden && det._movie?.id === state.detailId) { const y = det.scrollTop; det.innerHTML = detailHTML(det._movie); det.scrollTop = y; if (shareOpen()) renderShareSheet(); prepShare(); }
  }
}

// 畫面最底層的城市街景：每個城市一層，換區域時互相淡入淡出，圖沒抓好之前先不出現
function cityLayer(a) {
  const bg = $('#citybg');
  let el = bg.querySelector(`[data-city="${a}"]`);
  if (!el) {
    bg.insertAdjacentHTML('beforeend', `<div class="city" data-city="${a}"><img src="assets/3d/city-${a}.webp?v=2" alt="" decoding="async"></div>`);
    el = bg.lastElementChild;
  }
  return el;
}
// iOS 狀態列（瀏海那段）是系統畫的，只有「固定定位的元素」增加或減少時才會重新看網頁頂端的顏色，光換顏色不會更新：
// 換底色的同時放一個看不見的固定元素，馬上拿掉，讓它跟頁面一起變
function tintStatusBar() {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;visibility:hidden;pointer-events:none';
  document.body.append(d);
  setTimeout(() => d.remove(), 100);
}
async function showCity() {
  const a = AREA;
  document.documentElement.dataset.area = a;   // 整頁和彈出頁面（電影介紹、時刻表、設定）的底色用 CSS 變數換
  $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--tint').trim();
  tintStatusBar();
  const el = cityLayer(a);
  try { await el.firstElementChild.decode(); } catch {}
  if (a === AREA) for (const x of $('#citybg').children) x.classList.toggle('on', x === el);
}

// 換區域：記住選擇，篩選條件全部歸零，再抓那一區的場次
function setArea(a) {
  if (!AREAS[a] || a === AREA) return;
  AREA = a;
  try { localStorage.setItem(LS.area, a); } catch {}
  const { view, detailId } = state;
  Object.assign(state, STATE0, { view, detailId });
  showCity();
  const k = ST.kept[a];
  ST.req++; ST.loading = false; ST.error = null;
  Object.assign(ST, { data: k?.data || null, fetchedAt: k?.at || 0, date: null, query: '', filmId: null, ver: 'all', th: 'all', lang: 'all' });
  render();
  if (!k || Date.now() - k.at > AREA_FRESH) loadShowtimes();
}

// 選擇區域的選單（首頁點標題，從下面滑出來）
const AC = { data: null, at: 0 };   // 各區有場次的影城數（data/areas.json）
async function loadAreaCounts() {
  if (await loadData(AC, 'areas.json', 3600e3, 600e3) && areaOpen()) renderAreaSheet();
}
// 已經開著時只改有變的地方（影城數、打勾），整個重畫會讓選單再滑上來一次
function renderAreaSheet() {
  const el = $('#area-sheet');
  const kept = k => { const d = ST.kept[k]?.data; return d && new Set(d.shows.map(s => s.t)).size; };
  const on = picking || AREA;
  const html = `<div class="area-mask" data-action="area-close"></div>
    <div class="area-panel" role="dialog" aria-modal="true" aria-label="選擇區域">
      <span class="area-grab" aria-hidden="true"></span>
      <h2>選擇區域</h2>
      <div class="area-grid">${Object.entries(AREAS).map(([k, a]) => {
        const n = AC.data?.[k]?.theaters || kept(k), sub = [n ? `${n} 間影城` : '', a.note ? `（${a.note}）` : ''].filter(Boolean);
        return `<button class="area-card ${k === on ? 'on' : ''}" data-action="area-pick" data-area="${k}" aria-pressed="${k === on}">
          <span class="area-ck"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>
          <span class="area-pic"><img src="assets/3d/area-${k}.webp" alt="" draggable="false"></span><b>${a.name}</b><small>${sub.join('<br>')}</small></button>`;
      }).join('')}</div>
    </div>`;
  if ($('.area-panel', el)) patchHTML(el, html); else el.innerHTML = html;
}
const areaOpen = () => $('#area-sheet').classList.contains('show');
let areaTimer = null, picking = null;
function openArea(push = true) {
  const el = $('#area-sheet');
  if (areaOpen()) return;
  if (push) navPush({ ...navCur(), area: 1 });
  clearTimeout(areaTimer);
  el.hidden = false;
  renderAreaSheet();
  el.offsetHeight;             // 先算好「在畫面下面」的位置，加上 show 才會滑上來
  el.classList.add('show');
  loadAreaCounts();
  // 先把另外兩區的場次抓好（壓縮後各約 30 KB），選了就能直接換，不會先看到空白的卡片
  for (const k in AREAS) if (k !== AREA && !(Date.now() - ST.kept[k]?.at < AREA_FRESH)) fetchArea(k).catch(() => {});
}
// 往下滑出去，動畫結束才拿掉
function closeArea() {
  const el = $('#area-sheet');
  if (!areaOpen()) return;
  el.classList.remove('show', 'drag');
  const panel = $('.area-panel', el), mask = $('.area-mask', el);
  panel.style.transform = mask.style.opacity = '';
  clearTimeout(areaTimer);
  areaTimer = setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 320);
}
function backArea() {
  if (!areaOpen()) return;
  const pushed = navCur().area;
  closeArea();
  if (pushed) goBack();
}
// 選了一區：先打勾，場次還沒抓好就等一下（最多 4 秒），資料到了才換畫面、收起選單
async function pickArea(a) {
  if (picking || !areaOpen()) return;
  if (a === AREA) return backArea();
  picking = a;
  renderAreaSheet();
  if (!ST.kept[a]) await Promise.race([fetchArea(a).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
  picking = null;
  setArea(a);
  backArea();
}
// 按住選單往下拖就收起來：拖超過 70px 或快速往下甩就關，不夠就彈回去
function dragToClose(el, isOpen, back) {
  let d = null, moved = false;
  el.addEventListener('pointerdown', e => {
    moved = false;
    if (e.button > 0 || !e.isPrimary || !isOpen() || e.target.closest('.sh-list, .sh-dates')) return;   // 影城清單、日期自己要能捲
    d = { id: e.pointerId, y: e.clientY, dy: 0, h: $('.area-panel', el).offsetHeight, v: 0, py: e.clientY, pt: e.timeStamp };
  });
  window.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id || !isOpen()) return;
    const dy = e.clientY - d.y;
    if (!moved && Math.abs(dy) < 6) return;
    if (!moved) { moved = true; d.y += Math.sign(dy) * 6; el.classList.add('drag'); }
    d.dy = Math.max(0, e.clientY - d.y);
    if (e.timeStamp > d.pt) d.v = .4 * d.v + .6 * (e.clientY - d.py) / (e.timeStamp - d.pt);
    d.py = e.clientY; d.pt = e.timeStamp;
    $('.area-panel', el).style.transform = `translateY(${d.dy}px)`;
    $('.area-mask', el).style.opacity = Math.max(0, 1 - d.dy / d.h);
  }, { passive: true });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    const { dy, h, v, pt } = d; d = null;
    if (!moved || !isOpen()) return;
    const flick = e.type === 'pointerup' && e.timeStamp - pt < 100 && v > .3;
    if (dy > Math.min(70, h / 4) || (flick && dy > 12)) return back();
    el.classList.remove('drag');
    $('.area-panel', el).style.transform = $('.area-mask', el).style.opacity = '';
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  el.addEventListener('touchmove', e => { if (moved && e.cancelable) e.preventDefault(); }, { passive: false });   // 拖選單時後面的頁面不要跟著動
  // 拖完放開的那一下不算點到卡片
  el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}
dragToClose($('#area-sheet'), areaOpen, backArea);
dragToClose($('#share-sheet'), () => shareOpen(), backShare);

// 只把有變的文字、屬性換掉，圖片和沒變的元素留著（整塊重畫，圖片會閃一下）
function patchNode(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) return a.replaceWith(b);
  if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
  if (a.nodeType !== 1) return;
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  patchKids(a, b);
}
function patchKids(a, b) {
  const old = [...a.childNodes], now = [...b.childNodes];   // 先記下來：換過去的元素會從 b 裡消失
  now.forEach((n, i) => old[i] ? patchNode(old[i], n) : a.append(n));
  old.slice(now.length).forEach(n => n.remove());
}
function patchHTML(el, html) { const t = document.createElement('div'); t.innerHTML = html; patchKids(el, t); }

function indexShowtimes(data) {
  data.filmById = Object.fromEntries(data.films.map(f => [f.id, f]));
  data.theaterById = Object.fromEntries(data.theaters.map(t => [t.id, t]));
  for (const s of data.shows) {
    const [y, m, d] = s.d.split('-').map(Number);
    const [hh, mm] = s.time.split(':').map(Number);
    // 開眼把凌晨場（00:00–04:59）列在前一天，實際是隔天凌晨
    s.start = new Date(y, m - 1, d + (hh < 5 ? 1 : 0), hh, mm).getTime();
  }
  data.shows.sort((a, b) => a.start - b.start);
  data.dates = [...new Set(data.shows.map(s => s.d))].sort();
}

// 某天有公布場次的影城數（秀泰官網會提早公布好幾天，其他影城通常只有今明兩天）
function coverageHint(d) {
  if (d <= today()) return '';
  const n = new Set(ST.data.shows.filter(s => s.d === d).map(s => s.t)).size;
  const total = new Set(ST.data.shows.map(s => s.t)).size;
  return n < total ? `<p class="hint cover">這天目前只有 ${n} 間影城公布場次，其他影城通常前一天才會公布。</p>` : '';
}

function stDates() {
  const now = Date.now(), t = today();
  return ST.data.dates.filter(d => d >= t || ST.data.shows.some(s => s.d === d && s.start > now));
}
function dateLabel(d) {
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(y, m - 1, day);
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  const pre = d === today() ? '今天 ' : d === ymd(tmr) ? '明天 ' : '';
  return `${pre}${m}/${day}（${WEEK[dt.getDay()]}）`;
}
function hhmm(ms) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function ensureDate(filmId) {
  const dates = stDates();
  if (filmId) {
    // 單部電影：如果目前日期這部片沒有還沒開演的場次，跳到下一個有場次的日期
    const now = Date.now();
    const has = d => ST.data.shows.some(s => s.f === filmId && s.d === d && s.start > now);
    if (!ST.date || !dates.includes(ST.date) || !has(ST.date)) ST.date = dates.find(has) || ST.date || dates[0];
  } else if (!ST.date || !dates.includes(ST.date)) {
    ST.date = dates[0] || null;
  }
}

// 版本標籤分類：特別廳（金色）、廳名（藍色）、語言、其他
const SPECIAL_RE = /IMAX|4DX|DVA|SCREEN ?X|巨幕|丹普|TITAN|LED|Gold ?Class|杜比|Dolby|ATMOS|INFINITY ?VISION|MX4D|D-?BOX|頭等|VIP|Onyx|PREMIUM|BOOM|LUXE|至尊|貴賓廳|MUCROWN|REMMI|^IV\b|^B[.．]O[.．]X[.．]?$|OSIM|天王廳/i;
function verClass(v) {
  if (SPECIAL_RE.test(v)) return 'special';
  if (/廳$/.test(v)) return 'hall';
  if (/[語文]版$/.test(v)) return 'lang';
  return 'other';
}
const VER_RANK = { special: 0, hall: 1, lang: 2, other: 3 };

// 場次標籤正規化：各影城寫法不同（有的標語言、有的標廳名），App 自己整理成「廳別」＋「語言」兩欄
// 語言：看這部片在這一區所有場次。只有一種語言就不標；有國語配音＋原音就標「國語」／「原音」
function langOfVer(v) {
  if (verClass(v) !== 'lang') return null;
  if (/^(國|中)/.test(v)) return '國語';
  const m = v.match(/^(.)[語文]版$/);
  return m ? m[1] + '語' : null;
}
const langCache = new WeakMap();
function filmLangs(fid) {
  let byFilm = langCache.get(ST.data);
  if (!byFilm) langCache.set(ST.data, byFilm = new Map());
  const key = fid + '|' + (RT.cache[fid]?.ol || '');      // TMDB 原文語言載入後重新判斷
  if (byFilm.has(key)) return byFilm.get(key);
  const raw = s => s.v.map(langOfVer).find(Boolean) || null;
  const shows = ST.data.shows.filter(s => s.f === fid);
  const L = new Set(shows.map(raw).filter(Boolean));
  const hasNull = shows.some(s => !raw(s));
  const others = [...L].filter(x => x !== '國語');
  // 只有「國語版」和沒標語言的場次時，多半是華語片（有的影城才標國語版）；
  // 除非 TMDB 說原文不是華語，才算國語配音＋原音
  const ol = RT.cache[fid]?.ol;
  const dubbed = others.length || (hasNull && ol && !['zh', 'cn'].includes(ol));
  let label = () => null;                                   // 只有一種語言：不標
  if (L.has('國語') && dubbed) {
    // 國語配音＋原音
    label = s => raw(s) === '國語' ? '國語' : (others.length > 1 ? (raw(s) || '原音') : '原音');
  } else if (others.length > 1) {
    label = s => raw(s) || '原音';
  }
  byFilm.set(key, label);
  return label;
}
const showLang = s => filmLangs(s.f)(s);
// 廳別：特殊廳用統一名稱（IMAX、4DX、至尊廳…），其他一律「一般廳」
const showHalls = s => [...new Set(s.v.filter(v => verClass(v) === 'special').map(hallKey))];
// 影城自己的廳名（星光廳、黃寶廳…）只當廳號顯示
const roomOf = s => s.r || s.v.find(v => verClass(v) === 'hall') || '';
const extraTags = s => s.v.filter(v => verClass(v) === 'other');
function showTags(s) {
  const halls = showHalls(s);
  const lang = showLang(s);
  return (halls.length ? halls.map(h => `<span class="tag special">${esc(h)}</span>`).join('') : '<span class="tag">一般廳</span>')
    + (lang ? `<span class="tag lang">${esc(lang)}</span>` : '')
    + extraTags(s).map(v => `<span class="tag">${esc(v)}</span>`).join('');
}

// 共用：46×69 小海報（TMDB；沒有就漸層加片名）、分級彩色徽章
// 沒有海報時的佔位圖：深色漸層＋金色膠捲圖示（片名已經寫在旁邊，不重複）
const PH_ICO = '<svg class="ph-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="7.6" r="1.7"/><circle cx="12" cy="16.4" r="1.7"/><circle cx="7.6" cy="12" r="1.7"/><circle cx="16.4" cy="12" r="1.7"/><circle cx="12" cy="12" r=".6"/></svg>';
function miniPoster(fid, w = 'w92') {
  const r = RT.cache[fid];
  return `<div class="mini" data-action="film-info" data-film="${esc(fid)}" title="電影介紹">${r?.p ? `<img loading="lazy" src="${IMG}${w}${esc(r.p)}" alt="">` : `<span class="ph">${PH_ICO}</span>`}<i class="mi">i</i></div>`;
}
const RATING_SHORT = { 普遍級: '普', 保護級: '護', 輔12級: '輔12', 輔15級: '輔15', 限制級: '限' };
function ratingBadge(rating) {
  const r = RATING_SHORT[rating];
  return r ? `<span class="rb r-${r.replace(/\d+/, '')}">${r}</span>` : '';
}
const shortTh = name => String(name || '').replace(/^(MUVIE CINEMAS\s*)?台[北中南]/, '').replace(/(影城|戲院)$/, '');

function normTitle(s) {
  return String(s || '').normalize('NFKC').toLowerCase().replace(/祕/g, '秘').replace(/臺/g, '台')
    .replace(/[\s:：·・\-－—_,，.。!！?？'"“”‘’「」『』()（）《》〈〉\[\]【】&＆~～]/g, '');
}
function matchShowtimeFilm(m) {
  if (!ST.data) return null;
  // 這一區的片已經對到 TMDB 編號：直接用編號比對（經典榜的舊片不會被當成同名、名字開頭一樣的新片）
  const byId = ST.data.films.find(f => RT.cache[f.id]?.id === m.id);
  if (byId) return byId;
  const names = [m.title, m.original_title].map(normTitle).filter(Boolean);
  const films = ST.data.films.filter(f => !(RT.cache[f.id]?.id && RT.cache[f.id].id !== m.id));
  for (const n of names) {
    const f = films.find(f => normTitle(f.title) === n);
    if (f) return f;
  }
  for (const n of names) {
    if (n.length < 4) continue;
    const f = films.find(f => { const t = normTitle(f.title); return t.length >= 4 && (t.startsWith(n) || n.startsWith(t)); });
    if (f) return f;
  }
  return null;
}
// 熱門、好評、即將上映沒有日期可以選：從這些頁點進去的，不要沿用在別頁選過的日期
const hasDates = () => ['film', 'time', 'theater', 'hall'].includes(state.view);
const pageDate = () => !$('#st-sheet').hidden || hasDates() ? ST.date : null;   // 使用者現在看得到的日期
// 時刻表每個小時的小標題：00–04 點的場次算在前一天，過了午夜再看就已經是「今天」凌晨，不是隔天
const hourLabel = s => s.time < '05:00' ? (ymd(new Date(s.start)) > today() ? '凌晨（隔天）' : '凌晨') : `${s.time.slice(0, 2)}:00`;
function upcomingShows(filmId) {
  const now = Date.now();
  return ST.data ? ST.data.shows.filter(s => s.f === filmId && s.start > now) : [];
}

function openShowtimes(filmId, push = true, opts = {}) {
  if (!ST.data) { toast('場次資料還在載入'); return; }
  // 每次打開都從頭開始：日期回到外面頁面的日期，篩選全部清掉（在時刻表裡換的日期不會帶到下一部片）
  if (ST.filmId == null) ST.outerDate = ST.date;
  ST.date = opts.date || (hasDates() ? ST.outerDate : null);
  ST.filmId = filmId; ST.ver = opts.ver || 'all'; ST.th = opts.th || 'all'; ST.lang = 'all'; ST.showStarted = false;
  ensureDate(filmId);
  const el = $('#st-sheet');
  el.style.zIndex = ++sheetZ;
  el.hidden = false;
  document.body.style.overflow = 'hidden';
  if (push) navPush({ ...navCur(), st: filmId, top: 'st' });
  renderStSheet();
  el.scrollTop = 0;
}
function closeShowtimes() {
  ST.filmId = null;
  if (ST.outerDate !== undefined) { const changed = ST.date !== ST.outerDate; ST.date = ST.outerDate; ST.outerDate = undefined; if (changed) render(); }
  const el = $('#st-sheet');
  el.hidden = true;
  el.innerHTML = '';
  sheetClosed();
}

function renderStSheet() {
  const el = $('#st-sheet');
  if (el.hidden || !ST.data) return;
  const f = ST.data.filmById[ST.filmId];
  if (!f) { el.innerHTML = `<div class="sheet-bar solid safe-top"><button class="round-btn" data-action="close-st">‹</button></div><div class="empty">這部片已經沒有場次資料</div>`; return; }
  const y = el.scrollTop;
  const now = Date.now();
  const filmShows = ST.data.shows.filter(s => s.f === f.id);
  const dates = stDates().filter(d => filmShows.some(s => s.d === d));
  if (!dates.includes(ST.date)) ensureDate(f.id);          // 開著的時候過了午夜，或更新後那天沒有場次了
  const dayShows = filmShows.filter(s => s.d === ST.date);

  // 版本篩選（語言版本另外用下拉選單）
  const verCount = new Map(), langCount = new Map();
  for (const s of dayShows) {
    for (const v of [...showHalls(s), ...extraTags(s)]) verCount.set(v, (verCount.get(v) || 0) + 1);
    const l = showLang(s);
    if (l) langCount.set(l, (langCount.get(l) || 0) + 1);
  }
  if (ST.lang !== 'all' && !langCount.has(ST.lang)) ST.lang = 'all';
  const plainCount = dayShows.filter(s => !s.v.some(v => verClass(v) === 'special')).length;
  const vers = [...verCount.keys()].sort((a, b) => VER_RANK[verClass(a)] - VER_RANK[verClass(b)] || verCount.get(b) - verCount.get(a));
  const hasSpecial = vers.some(v => verClass(v) === 'special');
  if (ST.ver !== 'all' && !(ST.ver === '_special' || ST.ver === '_plain' ? hasSpecial : verCount.has(ST.ver))) ST.ver = 'all';

  // 影城篩選
  const thIds = [...new Set(dayShows.map(s => s.t))];
  if (ST.th !== 'all' && !thIds.includes(ST.th)) ST.th = 'all';

  let list = dayShows;
  if (ST.ver === '_special') list = list.filter(s => s.v.some(v => verClass(v) === 'special'));
  else if (ST.ver === '_plain') list = list.filter(s => !s.v.some(v => verClass(v) === 'special'));
  else if (ST.ver !== 'all') list = list.filter(s => showHalls(s).includes(ST.ver) || s.v.includes(ST.ver));
  if (ST.th !== 'all') list = list.filter(s => s.t === ST.th);
  if (ST.lang !== 'all') list = list.filter(s => showLang(s) === ST.lang);
  const started = list.filter(s => s.start <= now);
  const shown = ST.showStarted ? list : list.filter(s => s.start > now);

  const chip = (val, label, n) => `<button class="chip ${ST.ver === val ? 'on' : ''} ${val.startsWith('_') || val === 'all' ? '' : 'v-' + verClass(val)}" data-action="st-ver" data-ver="${esc(val)}">${esc(label)} <span class="n">${n}</span></button>`;
  const verChips = [
    chip('all', '全部', dayShows.length),
    hasSpecial ? chip('_special', '特別廳', dayShows.length - plainCount) : '',
    hasSpecial ? chip('_plain', '一般廳', plainCount) : '',
    ...vers.map(v => chip(v, v, verCount.get(v))),
  ].join('');

  // 同一個時間有好幾個影廳（或影城）時，時間只顯示一次，影廳疊在右邊
  const groups = [];
  for (const s of shown) {
    const g = groups[groups.length - 1];
    if (g && g[0].start === s.start) g.push(s); else groups.push([s]);
  }
  let lastLabel = '';
  const rows = groups.map(g => {
    const s = g[0];
    const label = hourLabel(s);
    let sep = '';
    if (label !== lastLabel) { sep = `<div class="hour-label">${label}</div>`; lastLabel = label; }
    const past = s.start <= now;
    const mins = Math.round((s.start - now) / 60000);
    const soon = !past && mins <= 120 ? `<span class="soon">${mins < 60 ? mins + ' 分鐘後' : Math.floor(mins / 60) + ' 小時 ' + (mins % 60) + ' 分後'}</span>` : '';
    const end = f.runtime ? `<div class="end">~${hhmm(s.start + f.runtime * 60000)}</div>` : '';
    const tm = `<div class="tm"><div class="hhmm">${s.time}</div>${end}</div>`;
    const body = (x, i) => {
      const th = ST.data.theaterById[x.t];
      return `<div class="grow">
          <div class="t">${esc(th?.name || x.t)}${roomOf(x) ? ` <span class="room">${esc(roomOf(x))}</span>` : ''}${past && i === 0 ? ' <span class="started">已開演</span>' : ''}</div>
          <div class="tags">${showTags(x)}${i === 0 ? soon : ''}</div>
        </div>`;
    };
    const link = x => { const href = safeUrl(ST.data.theaterById[x.t]?.site || ''); return href ? `href="${esc(href)}" target="_blank" rel="noopener"` : ''; };
    const chev = x => safeUrl(ST.data.theaterById[x.t]?.site || '') ? '<span class="chev">›</span>' : '';
    if (g.length === 1) {
      return `${sep}<a class="row show-row ${past ? 'past' : ''}" ${link(s)}>
        ${tm}${body(s, 0)}${chev(s)}
      </a>`;
    }
    return `${sep}<div class="row show-row show-grp ${past ? 'past' : ''}">
        ${tm}
        <div class="grp">${g.map((x, i) => `<a class="sub" ${link(x)}>${body(x, i)}${chev(x)}</a>`).join('')}</div>
      </div>`;
  }).join('');

  const html = `<div class="sheet-bar solid safe-top">
      <button class="round-btn" data-action="close-st" aria-label="返回">‹</button>
      <span style="width:36px"></span>
    </div>
    <div class="sheet-body">
      <div class="st-film">
        ${miniPoster(f.id)}
        <div class="grow">
          <h2 class="d-title">${esc(f.title)} ${ratingBadge(f.rating)}</h2>
          <div class="d-meta">${f.runtime ? `<span>片長 ${f.runtime} 分</span>` : ''}<span>${areaName()} ${new Set(filmShows.map(s => s.t)).size} 間影城</span></div>
          <button class="linkbtn info-link" data-action="film-info" data-film="${esc(f.id)}">電影介紹&nbsp;›</button>
        </div>
      </div>
      <div class="chips">${dates.map(d => `<button class="chip ${d === ST.date ? 'on' : ''}" data-action="st-date" data-date="${d}">${dateLabel(d)}</button>`).join('')}</div>
      ${coverageHint(ST.date)}
      <div class="chips">${verChips}</div>
      <div class="st-tools">
        <select id="st-th" class="select">
          <option value="all">全部影城（${thIds.length}）</option>
          ${thIds.map(id => ST.data.theaterById[id]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')).map(t => `<option value="${t.id}" ${ST.th === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
        </select>
        ${langCount.size ? `<select id="st-lang" class="select small">
          <option value="all">全部語言</option>
          ${[...langCount.keys()].map(v => `<option value="${esc(v)}" ${ST.lang === v ? 'selected' : ''}>${esc(v)}（${langCount.get(v)}）</option>`).join('')}
        </select>` : ''}
      </div>
      <div class="st-tools">
        ${started.length ? `<button class="chip" data-action="st-started">${ST.showStarted ? '隱藏' : '顯示'}已開演（${started.length}）</button>` : ''}
      </div>
      ${shown.length ? `<div class="list show-list">${rows}</div>` : `<div class="empty">${list.length ? '這些場次都已開演' : '沒有符合條件的場次'}</div>`}
      <p class="hint">時間下方是依片長估算的散場時間（不含廣告）。點場次會開啟該影城的官網訂票。</p>
      <p class="credit">場次資料來自各影城官網與開眼電影網，實際場次以各影城官網為準。</p>
    </div>`;
  keepChips(el, () => { el.innerHTML = html; });
  el.scrollTop = y;
}

/* ===== 首頁與五大區 ===== */
// 時刻表開著時，背後的頁面照舊用自己的日期（時刻表裡換日期不影響外面）
function render() {
  if (ST.outerDate === undefined) return renderPage();
  const d = ST.date; ST.date = ST.outerDate;
  try { renderPage(); } finally { ST.outerDate = ST.date; ST.date = d; }
}
function renderPage() {
  const v = VIEWS[state.view] ? state.view : 'home';
  $('#btn-back').hidden = v === 'home';
  document.body.classList.toggle('at-home', v === 'home');
  const pic = { film: 'camera', time: 'clock', theater: 'seat', hall: 'screenx', hot: 'popcorn', rating: 'star', soon: 'clapper' }[v];
  if (v === 'home') { const src = `assets/3d/area-${AREA}.webp`, logo = $('#logo'); if (logo.getAttribute('src') !== src) logo.src = src; }
  const title = v === 'home' ? `<button class="area-btn" data-action="area-open" aria-haspopup="dialog" aria-label="${esc(VIEWS.home.title)}，點這裡換區域">${esc(VIEWS.home.title)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9.5 6 6 6-6"/></svg></button>`
    : esc(VIEWS[v].title) + (pic ? `<img class="t-pic p-${pic}" src="assets/3d/${pic}.webp?v=2" alt="">` : '');
  if ($('#title')._html !== title) { $('#title').innerHTML = title; $('#title')._html = title; }
  const view = $('#view');
  if (v === 'film') {
    // 有輸入框：輸入框已存在時只更新結果，避免打字時鍵盤被收起
    const html = renderFilmView();
    if ($('#st-q', view) && $('#st-results', view)) {
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      if ($('#st-results', tmp)) {
        // 重畫時保留每一列橫向捲動的位置
        const pos = {};
        view.querySelectorAll('.shelf').forEach(el => { pos[$('h3', el).textContent] = $('.hscroll', el).scrollLeft; });
        $('#st-results', view).replaceWith($('#st-results', tmp));
        view.querySelectorAll('.shelf').forEach(el => { const x = pos[$('h3', el).textContent]; if (x) $('.hscroll', el).scrollLeft = x; });
        const head = $('#st-head', tmp);
        if (head && $('#st-head', view)) keepChips(view, () => $('#st-head', view).replaceWith(head));
        return;
      }
    }
    keepChips(view, () => { view.innerHTML = html; });
    return;
  }
  const fn = { home: renderHome, theater: renderTheaterView, time: renderTimeView, hall: renderHallView, rating: renderRatingView, hot: renderHotView, soon: renderSoonView }[v];
  if (v === 'home' && $('.hgrid', view)) { patchHTML(view, fn()); return; }
  keepChips(view, () => { view.innerHTML = fn(); });
}

// 重畫時保留每一排選項（.chips）的橫向捲動位置；剛點的那顆若在畫面外，只帶進來，不捲回開頭
let lastChip = null;
const chipRowKey = (el, i) => el.dataset.key || `${el.querySelector('[data-action]')?.dataset.action || ''}#${i}`;
function keepChips(root, doRender) {
  const pos = {};
  root.querySelectorAll('.chips').forEach((el, i) => { pos[chipRowKey(el, i)] = el.scrollLeft; });
  doRender();
  root.querySelectorAll('.chips').forEach((el, i) => { const x = pos[chipRowKey(el, i)]; if (x) el.scrollLeft = x; });
  if (lastChip) {
    const c = [...root.querySelectorAll('.chips .chip')].find(b => b.dataset.action === lastChip.act && b.dataset[lastChip.k] === lastChip.v);
    if (c) {
      const row = c.closest('.chips');
      const l = c.offsetLeft - row.offsetLeft, r = l + c.offsetWidth;
      if (l < row.scrollLeft) row.scrollLeft = l - 12;
      else if (r > row.scrollLeft + row.clientWidth) row.scrollLeft = r - row.clientWidth + 12;
    }
    lastChip = null;
  }
}

function goView(v, extra = {}) {
  Object.assign(state, { th: null }, extra);
  // 帶過來的日期在這間影城已經沒有場次（例如過了午夜還停在昨天）：改選有場次的那天
  if (state.th && ST.data && !upcoming().some(s => s.t === state.th && s.d === ST.date)) ST.date = null;
  state.view = v;
  navPush({ view: v, th: state.th });
  window.scrollTo(0, 0);
  render();
}

function needData() {
  if (ST.data) return '';
  if (ST.error) return `<div class="empty">場次資料無法載入<br><br><button class="btn secondary" data-action="st-reload">重試</button></div>`;
  return '<div class="spinner"></div>';
}

function upcoming() {
  const now = Date.now();
  return ST.data.shows.filter(s => s.start > now);
}

function renderHome() {
  const up = ST.data ? upcoming() : [];
  // 正在上映＝還有場次的片，扣掉「之後才有場次」的（那些算在即將上映，兩張卡不重複算）
  const later = ST.data ? laterFilms() : [];
  const nFilm = new Set(up.map(s => s.f)).size - later.length;
  const soon = up.filter(s => s.start <= Date.now() + 3 * 3600e3).length;
  const halls = [...hallStats(up).keys()].slice(0, 4).join('、');
  const info = {
    film: ST.data ? `${nFilm} 部正在上映` : '',
    theater: ST.data ? `${areaName()} ${new Set(up.map(s => s.t)).size} 間影城有場次` : '',
    time: ST.data ? `接下來 3 小時有 ${soon} 場` : '',
    hall: ST.data ? (halls || '目前沒有特殊廳場次') : '',
    rating: 'IMDb 評分・票房・歷史經典',
    hot: ST.data ? hotList()[0]?.f.title || '' : '',   // 排片最多的片（前面的火焰圖示就是「排片最多」）
    soon: ST.data ? `${later.length} 部之後才有場次` : '',
  };
  // 接下來 9 小時，每小時幾場；前 3 根（藍色）加起來就是「接下來 3 小時有 N 場」
  const now = Date.now(), per = Array(9).fill(0);
  for (const s of up) { const h = Math.floor((s.start - now) / 3600e3); if (h < 9) per[Math.max(0, h)]++; }
  const top = Math.max(1, ...per);
  const bars = `<span class="h-bars" aria-hidden="true">${per.map((n, i) => `<i class="${i < 3 ? 'on' : ''}" style="height:${Math.max(9, Math.round(n / top * 100))}%"></i>`).join('')}</span>`;
  const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.62 5.5 6 .78-4.4 4.16 1.12 5.96L12 16.7l-5.34 2.9 1.12-5.96-4.4-4.16 6-.78z"/></svg>';
  const pic = k => `<img class="h-obj" src="assets/3d/${k}.webp?v=2" alt="">`;
  const hallChips = halls ? halls.split('、').slice(0, 3).map(h => `<span class="h-chip">${esc(h)}</span>`).join('') : info.hall ? `<span class="ts">${esc(info.hall)}</span>` : '<span class="h-chip" style="visibility:hidden">IMAX</span>';
  const txt = k => `<span class="gt"><span class="tt">${VIEWS[k].title}</span><span class="ts">${esc(info[k]) || '&nbsp;'}</span></span>`;
  const T = (k, inner) => `<button class="hcell c-${k}" data-action="go" data-view="${k}">${inner}</button>`;
  const tiles = [
    T('film', `<span class="h-inset">${pic('camera')}</span><span class="h-foot">${txt('film')}<span class="h-go"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg></span></span>`),
    T('time', `${bars}${txt('time')}`),
    T('theater', `${pic('seat')}${txt('theater')}`),
    T('hall', `<span class="gt"><span class="tt">${VIEWS.hall.title}</span><span class="h-chips">${hallChips}</span></span><span class="h-inset">${pic('screenx')}</span>`),
    T('hot', `${pic('popcorn')}<span class="tt">${VIEWS.hot.title}</span>${info.hot ? `<span class="ts h-top1"><img src="assets/3d/fire.webp" alt="排片最多："><span>${esc(info.hot)}</span></span>` : '<span class="ts">&nbsp;</span>'}`),
    T('rating', `<span class="h-stars">${star.repeat(5)}</span>${txt('rating')}`),
    T('soon', `${txt('soon')}<span class="h-stub">${pic('clapper')}</span>`),
  ].join('');
  const upd = ST.data ? new Date(ST.data.updated) : null;
  return `<div class="hgrid">${tiles}${petHTML()}</div>
    ${ST.error && !ST.data ? '<p class="hint" style="color:var(--red)">場次資料無法載入</p>' : ''}
    ${upd ? `<p class="hint" style="text-align:center">場次更新於 ${upd.getMonth() + 1}/${upd.getDate()} ${hhmm(upd)} · <button class="linkbtn" data-action="st-reload">${ST.loading ? '更新中…' : '重新整理'}</button> · v${APP_VERSION}</p>` : `<p class="hint" style="text-align:center">v${APP_VERSION}</p>`}`;
}

/* 首頁的柴犬：平常是一整張圖，點了換成分層圖（頭、身體、手）動一下，動完換回來；三種反應輪流 */
const petHTML = () => { const i = (c, n) => `<img class="${c}" src="assets/3d/pet-${n}.webp" alt="">`;
  return `<div class="pet pet-shiba">${i('pet-0', 'shiba')}<div class="pet-mv" aria-hidden="true"><div class="pet-clip"><div class="pet-in">${i('pet-arm', 'arm')}${i('pet-b2', 'body2')}${i('pet-b1', 'body1')}<div class="pet-hd">${i('pet-h0', 'head')}${i('pet-h1', 'headop')}</div></div></div><div class="pet-low">${i('pet-b2', 'body2')}${i('pet-b1', 'body1')}</div><span class="pet-bub">汪！</span><i class="pet-ht a"></i><i class="pet-ht b"></i><i class="pet-ht c"></i></div><button class="pet-tap" data-action="pet" aria-label="柴犬"></button></div>`; };
let petN = 0;
async function petPlay(pet) {
  if (!pet || pet.classList.contains('act')) return;
  const run = pet._run = {};
  try { await Promise.all([...pet.querySelectorAll('.pet-mv img')].map(i => i.decode())); } catch { return; }   // 圖還沒載好（沒網路）就先不動
  if (pet._run !== run || !pet.isConnected) return;
  pet.getAnimations({ subtree: true }).forEach(a => a.cancel());
  const kind = petN++ % 3, out = [], D = [1700, 2500, 2100][kind];
  const go = (s, kf) => out.push(pet.querySelector(s).animate(kf.map(([offset, k, easing = 'ease-in-out']) => ({ offset, easing, ...k })), D));
  const T = (y, r = 0, sx = 1, sy = 1, x = 0) => ({ transform: `translate(${x}%, ${y}%) rotate(${r}deg) scale(${sx}, ${sy})` });
  const eyes = spans => [['.pet-h1', 1], ['.pet-h0', 0]].forEach(([s, v]) => go(s, [[0, { opacity: 1 - v }, 'step-end'], ...spans.flatMap(([a, b]) => [[a, { opacity: v }, 'step-end'], [b, { opacity: 1 - v }, 'step-end']]), [1, { opacity: 1 - v }]]));   // 睜眼的時段
  pet.classList.toggle('wave', kind === 2);
  pet.classList.add('act');
  if (kind === 0) {           // 愣一下，「汪！」兩聲，頭左右歪
    const b = (s, r = 0) => ({ opacity: s ? 1 : 0, transform: `scale(${s || .2}) rotate(${r}deg)` });
    eyes([[.03, .22], [.36, .5]]);
    go('.pet-hd', [[0, T(0)], [.06, T(4, 0, 1.03, .95)], [.14, T(-5, 0, .98, 1.03)], [.22, T(0)], [.27, T(-5, -11, 1.02, 1.02, -1)], [.36, T(0, -13, 1, 1, -1)], [.48, T(0, -13, 1, 1, -1)], [.55, T(-5, 11, 1.02, 1.02, 1)], [.63, T(0, 13, 1, 1, 1)], [.8, T(0, 13, 1, 1, 1)], [.9, T(-1, -2)], [1, T(0)]]);
    go('.pet-bub', [[0, b(0)], [.22, b(0)], [.29, b(1.15, -6)], [.35, b(1, -4)], [.46, b(1, -4)], [.52, b(.82)], [.58, b(1.2, 5)], [.64, b(1, 3)], [.82, b(1, 3)], [.9, b(0)], [1, b(0)]]);
  } else if (kind === 1) {    // 躲貓貓：縮到卡片後面只剩兩隻手，探頭左右看，再蹦出來
    const down = 'cubic-bezier(.6,0,.9,.6)', pop = 'cubic-bezier(.2,.7,.3,1)';
    eyes([[.02, .74]]);
    go('.pet-in', [[0, T(0)], [.05, T(0, 0, .97, 1.1)], [.1, T(0, 0, .97, 1.1), down], [.19, T(86)], [.34, T(86), pop], [.42, T(41)], [.48, T(41)], [.53, T(41, 0, 1, 1, -7)], [.59, T(41, 0, 1, 1, -7)], [.64, T(41, 0, 1, 1, 7)], [.7, T(41, 0, 1, 1, 7)], [.74, T(48), pop], [.8, T(0, 0, .95, 1.14)], [.87, T(0, 0, 1.04, .94)], [.93, T(0, 0, .99, 1.03)], [1, T(0)]]);
  } else {                    // 舉起一隻手揮三下，頭上冒愛心
    const h = (o, v, k, z, x, q) => ({ opacity: o, transform: `translate(${x * k}%, ${v}%) scale(${z}) rotate(${q}deg)` });
    go('.pet-arm', [[0, -62], [.1, 8], [.2, -16], [.31, 10], [.42, -16], [.53, 10], [.64, -16], [.75, 6], [.88, 4], [1, -62]].map(([t, r]) => [t, T(0, r)]));
    go('.pet-hd', [[0, T(0)], [.1, T(-3, 5)], [.31, T(0, 8)], [.42, T(-3, 5)], [.53, T(0, 8)], [.64, T(-3, 5)], [.85, T(0, 6)], [1, T(0)]]);
    [['a', .08, -34, -8], ['b', .24, 30, 8], ['c', .4, -6, -4]].forEach(([s, t, x, q]) => go('.pet-ht.' + s, [[0, h(0, 0, 0, .2, x, q)], [t, h(0, 0, 0, .2, x, q)], [t + .08, h(1, -60, .5, 1.15, x, q), 'ease-out'], [t + .32, h(1, -190, 1.6, 1, x, q), 'ease-out'], [t + .44, h(0, -250, 2, .9, x, q)], [1, h(0, -250, 2, .9, x, q)]]));
  }
  await Promise.allSettled(out.map(a => a.finished));
  if (pet._run === run) pet.classList.remove('act', 'wave');
}

// 日期列（只列出有場次的日期）
function dateChips(dates) {
  return `<div class="chips">${dates.map(d => `<button class="chip ${d === ST.date ? 'on' : ''}" data-action="date" data-date="${d}">${dateLabel(d)}</button>`).join('')}</div>`;
}
function pickDate(dates, hasUpcoming) {
  if (!dates.includes(ST.date)) ST.date = dates.find(hasUpcoming || (() => true)) || dates[0] || null;
}

// 一場（時段區、特殊廳區用）：點了打開這部片的全部場次
function showRows(list, { film = true, theater = true, ver } = {}) {
  let last = '';
  return list.map(s => {
    const f = ST.data.filmById[s.f];
    const th = ST.data.theaterById[s.t];
    const label = hourLabel(s);
    let sep = '';
    if (label !== last) { sep = `<div class="hour-label">${label}</div>`; last = label; }
    const end = f?.runtime ? `<div class="end">到 ${hhmm(s.start + f.runtime * 60000)}</div>` : '';
    const main = film ? `${esc(f?.title || '')} ${ratingBadge(f?.rating)}` : esc(th?.name || '');
    const sub = [film && theater ? th?.name : '', roomOf(s)].filter(Boolean).join(' · ');
    return `${sep}<button class="row show-row" data-action="open-st" data-film="${esc(s.f)}" data-date="${s.d}" data-th="${theater ? '' : esc(s.t)}" ${ver ? `data-ver="${esc(ver)}"` : ''}>
        <div class="tm"><div class="hhmm">${s.time}</div>${end}</div>
        ${film ? miniPoster(s.f) : ''}
        <div class="grow">
          <div class="t">${main}</div>
          ${sub ? `<div class="s">${esc(sub)}</div>` : ''}
          <div class="tags">${showTags(s)}</div>
        </div>
      </button>`;
  }).join('');
}

/* ----- 第一區：找電影（海報牆，Netflix 式橫向分類列） ----- */
const GENRES = { 28: '動作', 12: '冒險', 16: '動畫', 35: '喜劇', 80: '犯罪', 99: '紀錄', 18: '劇情', 10751: '家庭', 14: '奇幻', 36: '歷史', 27: '恐怖', 10402: '音樂', 9648: '懸疑', 10749: '愛情', 878: '科幻', 53: '驚悚', 10752: '戰爭', 37: '西部', 10770: '電視電影' };
const LANGS = { zh: '華語', cn: '粵語', en: '英語', ja: '日語', ko: '韓語', fr: '法語', es: '西語', de: '德語', it: '義語', th: '泰語', hi: '印度', ru: '俄語' };
// 語言代碼 → 中文：常見的用上面的簡稱，其他的問系統（「印尼文」改成「印尼語」）
let langDN; try { langDN = new Intl.DisplayNames(['zh-Hant-TW'], { type: 'language' }); } catch {}
function langOf(c) {
  if (!c) return '';
  if (c === 'xx') return '無對白';
  let n = LANGS[c]; if (!n) { try { n = langDN?.of(c)?.replace(/文$/, '語'); } catch {} }
  return n || c.toUpperCase();
}
// 一部片在選定日期的摘要
function filmSummary(fid, dayShows) {
  const f = ST.data.filmById[fid];
  const now = Date.now();
  const r = rateOf(fid);
  const halls = [...new Set(dayShows.flatMap(s => s.v.filter(v => verClass(v) === 'special').map(hallKey)))];
  const dub = [...new Set(dayShows.flatMap(s => s.v.filter(v => verClass(v) === 'lang')))];
  // 語言：原文（TMDB）＋有沒有國語配音；沒有 TMDB 資料時用場次上的版本標示
  let lang = r && !r.none ? langOf(r.ol) : '';
  const mandarin = dub.some(x => /^(國|中)/.test(x));
  if (lang && lang !== '華語' && mandarin) lang += '/國語';
  if (!lang) lang = dub.map(x => x.replace(/版$/, '')).slice(0, 2).join('/');
  return { f, r, halls, lang, n: dayShows.length, up: dayShows.filter(s => s.start > now).length, ths: new Set(dayShows.map(s => s.t)).size, first: dayShows[0] };
}

// 在 from～to 之間上映的話，傳回上映日（有好幾個就用最近的），沒有就是空的。開眼寫的是第一次上映的日期，重新上映的日期在 TMDB 才有，所以兩邊都看
const releasedIn = (fid, from, to) => [XR.data?.films?.[fid]?.info?.release, ...(RT.cache[fid]?.d || [])].filter(d => d >= from && d <= to).sort().pop() || '';

// dateNote：最下面一行改寫這個；rel：上映日，寫在剩幾場的前面
function posterCard(x, { dateNote = '', rel = '' } = {}) {
  const left = rel ? `${rel} 上映 · ${x.up ? `剩 ${x.up} 場` : '已開演'}` : x.up ? `${x.ths} 間 · 剩 ${x.up} 場` : `${x.first?.d < today() ? '' : '今天'}已全部開演`;
  const f = x.f;
  const img = x.r?.p ? posterImg(x.r.p) : `<div class="noimg ph">${PH_ICO}</div>`;
  const rs = RATING_SHORT[f.rating] || '';
  const meta = [x.lang, f.runtime ? `${f.runtime}分` : ''].filter(Boolean).join(' · ');
  return `<button class="pcard ${x.up || dateNote ? '' : 'past'}" data-action="open-st" data-film="${esc(f.id)}" ${x.first ? `data-date="${x.first.d}"` : ''}>
      <div class="poster">${img}
        <span class="info-pill" data-action="film-info" data-film="${esc(f.id)}">介紹</span>
        ${rs ? `<span class="rb rate r-${rs.replace(/\d+/, '')}">${rs}</span>` : ''}
        ${(v => v != null ? `<span class="badge"><i class="st">★</i> ${v.toFixed(1)}</span>` : '')(scoresOf(f.id).score)}
      </div>
      <div class="name">${esc(f.title)}</div>
      <div class="meta">${esc(meta || ' ')}</div>
      <div class="halls">${x.halls.slice(0, 1).map(h => `<span>${esc(h)}</span>`).join('')}${x.halls.length > 1 ? `<span class="more">+${x.halls.length - 1}</span>` : ''}</div>
      <div class="meta">${dateNote || left}</div>
    </button>`;
}
function shelf(title, cards, sub = '') {
  if (!cards.length) return '';
  return `<section class="shelf"><h3>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</h3><div class="hscroll">${cards.join('')}</div></section>`;
}

function renderFilmView() {
  const wait = needData();
  if (wait) return wait;
  ensureRatings();
  ensureDate();
  const dates = stDates();
  const upd = new Date(ST.data.updated);
  const head = `<div id="st-head">
      ${dateChips(dates)}
      <p class="hint" style="margin:2px 4px 10px">${areaName()} ${new Set(upcoming().map(s => s.t)).size} 間影城有場次 · 更新於 ${upd.getMonth() + 1}/${upd.getDate()} ${hhmm(upd)}
        · <button class="linkbtn" data-action="st-reload">${ST.loading ? '更新中…' : '重新整理'}</button>
        <span id="poster-prog">${RT.running ? ` · 海報載入中 ${RT.done}/${RT.total}` : ''}</span></p>
      ${ST.date ? coverageHint(ST.date) : ''}
    </div>`;

  const byFilm = new Map();
  for (const s of ST.data.shows) if (s.d === ST.date) (byFilm.get(s.f) || byFilm.set(s.f, []).get(s.f)).push(s);
  const items = [...byFilm.entries()].filter(([fid]) => ST.data.filmById[fid]).map(([fid, list]) => filmSummary(fid, list));
  const byCount = (a, b) => (b.up > 0) - (a.up > 0) || b.up - a.up || b.n - a.n;

  // 這天沒場次、之後才有的片（即將上映）
  const now = Date.now();
  const later = ST.data.films.filter(f => !byFilm.has(f.id)).map(f => {
    const fut = ST.data.shows.filter(s => s.f === f.id && s.start > now && s.d > ST.date);
    if (!fut.length) return null;
    const x = filmSummary(f.id, fut.filter(s => s.d === fut[0].d));
    const [, m, d] = fut[0].d.split('-').map(Number);
    return { x, note: `${m}/${d} 起有場次`, start: fut[0].start };
  }).filter(Boolean).sort((a, b) => a.start - b.start);

  const q = normTitle(ST.query);
  let body;
  if (q) {
    const hit = items.filter(x => normTitle(x.f.title).includes(q)).sort(byCount).map(x => posterCard(x));
    const hitLater = later.filter(l => normTitle(l.x.f.title).includes(q)).map(l => posterCard(l.x, { dateNote: l.note }));
    body = hit.length || hitLater.length
      ? `<div class="pgrid">${hit.join('')}${hitLater.join('')}</div>`
      : `<div class="empty">找不到「${esc(ST.query)}」</div>`;
  } else if (!items.length && !later.length) {
    body = '<div class="empty">這天沒有場次資料</div>';
  } else {
    const all = [...items].sort(byCount);
    const rows = [shelf('熱映中', all.map(x => posterCard(x)), `${all.length} 部 · 依場次多寡`)];
    // 最新上映：選到的這天往前算 7 天（含這天）內上映的，新的在前；同一天上映的照場次多寡
    const to = ST.date || today(), [y, mo, dd] = to.split('-').map(Number), from = ymd(new Date(y, mo - 1, dd - 6));
    const fresh = all.map(x => ({ x, d: releasedIn(x.f.id, from, to) })).filter(o => o.d).sort((a, b) => b.d.localeCompare(a.d));
    rows.push(shelf('最新上映', fresh.map(o => posterCard(o.x, { rel: `${+o.d.slice(5, 7)}/${+o.d.slice(8)}` })), '近 7 天 · 由新到舊'));
    const good = all.filter(x => x.r && !x.r.none && x.r.n >= 10 && x.r.v >= 7).sort((a, b) => b.r.v - a.r.v);
    rows.push(shelf('好評推薦', good.map(x => posterCard(x)), 'TMDB 7 分以上'));
    // 依類型（TMDB）
    const byGenre = new Map();
    for (const x of all) for (const g of x.r?.g || []) if (GENRES[g]) (byGenre.get(g) || byGenre.set(g, []).get(g)).push(x);
    [...byGenre.entries()].filter(([, l]) => l.length >= 2).sort((a, b) => b[1].length - a[1].length)
      .forEach(([g, l]) => rows.push(shelf(GENRES[g], l.map(x => posterCard(x)))));
    rows.push(shelf('即將上映', later.map(l => posterCard(l.x, { dateNote: l.note })), '之後的日期才有場次'));
    body = rows.join('');
  }
  return `${head}
    <div class="searchbox">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input id="st-q" type="search" enterkeyhint="search" placeholder="篩選片名" value="${esc(ST.query)}" autocomplete="off">
    </div>
    <div id="st-results">${body}${CREDIT}</div>`;
}

/* ----- 第二區：找影城 ----- */
const BRANDS = [[/威秀|MUVIE/i, '威秀'], [/秀泰/, '秀泰'], [/新光/, '新光'], [/in89/i, 'in89'], [/國賓/, '國賓'], [/喜樂時代/, '喜樂時代'], [/美麗華/, '美麗華'], [/美麗新/, '美麗新']];
const BRAND_ORDER = [...BRANDS.map(([, b]) => b), '其他影城'];
// 影城標誌的細線條版（照官網標誌重畫，跟特殊廳的圖示同一種風格）
const BRAND_IMG = { 威秀: 'vieshow', 秀泰: 'showtime', 新光: 'shinkong', in89: 'in89', 國賓: 'ambassador', 喜樂時代: 'century', 美麗華: 'miramar', 美麗新: 'miranew' };
const brandOf = name => (BRANDS.find(([re]) => re.test(name)) || [, '其他影城'])[1];
function renderTheaterView() {
  const wait = needData();
  if (wait) return wait;
  const now = Date.now();
  const t = today();
  if (!state.th) {
    const up = upcoming();
    const items = ST.data.theaters.map(th => {
      const mine = up.filter(s => s.t === th.id);
      return { th, mine, todayN: mine.filter(s => s.d === t).length, days: new Set(mine.map(s => s.d)).size, sp: [...hallStats(mine).keys()].slice(0, 4) };
    });
    const row = x => `<button class="row film-row ${x.mine.length ? '' : 'past'}" data-action="pick-th" data-th="${x.th.id}">
        <div class="grow"><div class="t">${esc(x.th.name)}</div>
          <div class="s">${x.mine.length ? `今天還有 ${x.todayN} 場 · 有 ${x.days} 天的場次` : '暫無場次'}</div>
          ${x.sp.length ? `<div class="tags">${x.sp.map(k => `<span class="tag special">${esc(k)}</span>`).join('')}</div>` : ''}</div>
        <span class="chev">›</span></button>`;
    const groups = new Map();
    for (const x of items.filter(x => x.mine.length)) (groups.get(brandOf(x.th.name)) || groups.set(brandOf(x.th.name), []).get(brandOf(x.th.name))).push(x);
    const none = items.filter(x => !x.mine.length);
    // 品牌做成跟特殊廳一樣的卡片，可多選；一個都沒選就全部列出來
    const order = BRAND_ORDER.filter(b => groups.has(b));
    const picked = state.brands.filter(b => order.includes(b));
    const cards = order.length < 2 ? '' : `<div class="hall-cards">${order.map(b => { const g = groups.get(b); return `<button class="hcard ${picked.includes(b) ? 'on' : ''}" data-action="brand" data-brand="${esc(b)}">
        ${BRAND_IMG[b] ? `<img class="hc-ico brand" src="assets/ui/brand-${BRAND_IMG[b]}.svg" alt="" aria-hidden="true">` : ''}
        <span class="hc-t">${esc(b)}</span><span class="hc-d">${g.length} 間影城</span><span class="hc-n">今天還有 ${g.reduce((n, x) => n + x.todayN, 0)} 場</span></button>`; }).join('')}</div>`;
    return cards + order.filter(b => !picked.length || picked.includes(b)).map(b => `<div class="section-label">${b}</div>
        <div class="list">${groups.get(b).sort((a, c) => a.th.name.localeCompare(c.th.name, 'zh-Hant')).map(row).join('')}</div>`).join('')
      + (none.length && !picked.length ? `<div class="section-label">暫無場次</div><div class="list">${none.map(row).join('')}</div>` : '')
      + CREDIT;
  }
  const th = ST.data.theaterById[state.th];
  if (!th) return '<div class="empty">找不到這間影城</div>';
  const mine = ST.data.shows.filter(s => s.t === th.id);
  const dates = stDates().filter(d => mine.some(s => s.d === d));
  pickDate(dates, d => mine.some(s => s.d === d && s.start > now));
  const day = mine.filter(s => s.d === ST.date && s.start > now);
  const byFilm = new Map();
  for (const s of day) (byFilm.get(s.f) || byFilm.set(s.f, []).get(s.f)).push(s);
  const films = [...byFilm.entries()].sort((a, b) => a[1][0].start - b[1][0].start);
  const cards = films.map(([fid, list]) => {
    const f = ST.data.filmById[fid];
    const lang = filmSummary(fid, list).lang;
    const times = list.map(s => {
      const sp = s.v.find(v => verClass(v) === 'special');
      // 特殊廳只寫一次廳名（不再「丹普」「丹普廳」重複）
      return `<span class="tchip ${sp ? 'sp' : ''}">${s.time}${sp ? `<small>${esc(hallKey(sp))}</small>` : ''}</span>`;
    }).join('');
    return `<div class="fcard" data-action="open-st" data-film="${esc(fid)}" data-th="${th.id}" data-date="${ST.date}">
        ${miniPoster(fid)}
        <div class="bd">
          <div class="ft">${esc(f?.title || '')} ${ratingBadge(f?.rating)}</div>
          <div class="fs">${esc([f?.runtime ? `${f.runtime} 分` : '', lang].filter(Boolean).join(' · '))}</div>
          <div class="times">${times}</div>
        </div>
      </div>`;
  }).join('');
  const site = safeUrl(th.site || '');
  const todayN = mine.filter(s => s.d === t && s.start > now).length;
  return `<div class="thcard"><div class="nm">${esc(th.name)}</div><div class="m">${esc(brandOf(th.name))} · 今天還有 ${todayN} 場${site ? ` · <a href="${esc(site)}" target="_blank" rel="noopener">官網訂票&nbsp;›</a>` : ''}</div></div>
    ${dateChips(dates)}
    ${films.length ? cards : `<div class="empty">${dates.length ? '這天的場次都已開演' : '目前沒有這間影城的場次資料'}</div>`}
    ${CREDIT}`;
}

/* ----- 第三區：找時段 ----- */
const SLOTS = [
  { id: 'soon', label: '接下來 3 小時' },
  { id: 'morning', label: '早場 05:00–12:00', h: [5, 12] },
  { id: 'noon', label: '午場 12:00–17:00', h: [12, 17] },
  { id: 'eve', label: '傍晚 17:00–20:00', h: [17, 20] },
  { id: 'night', label: '晚場 20:00–23:00', h: [20, 23] },
  { id: 'late', label: '深夜 23:00–隔天 05:00', h: [23, 29] },
  { id: 'custom', label: '自訂' },
];
// 以「場次日」計算的小時：凌晨 00–04 點算前一天的 24–28 點
const showHour = s => { const h = +s.time.slice(0, 2); return h < 5 ? h + 24 : h; };
const hourName = h => h >= 24 ? `凌晨 ${h - 24}` : `${h}`;
function renderTimeView() {
  const wait = needData();
  if (wait) return wait;
  const now = Date.now();
  const slot = SLOTS.find(x => x.id === state.slot) || SLOTS[0];
  const chips = `<div class="chips">${SLOTS.map(x => `<button class="chip ${x.id === slot.id ? 'on' : ''}" data-action="slot" data-slot="${x.id}">${x.id === 'soon' ? `接下來 3 小時 ${hhmm(now)}–${hhmm(now + 3 * 3600e3)}` : x.label}</button>`).join('')}</div>`;
  let list, head = '';
  if (slot.id === 'soon') {
    list = upcoming().filter(s => s.start <= now + 3 * 3600e3);
  } else {
    const dates = stDates();
    pickDate(dates, d => ST.data.shows.some(s => s.d === d && s.start > now));
    const [a, b] = slot.id === 'custom' ? [state.from, state.to] : slot.h;
    list = ST.data.shows.filter(s => s.d === ST.date && s.start > now && showHour(s) >= a && showHour(s) < b);
    head = dateChips(dates);
    if (slot.id === 'custom') {
      const opts = (sel, max) => Array.from({ length: 25 }, (_, i) => i + 5).filter(h => h <= max)
        .map(h => `<option value="${h}" ${h === sel ? 'selected' : ''}>${hourName(h)} 點</option>`).join('');
      head += `<div class="st-tools">
          <select id="t-from" class="select">${opts(state.from, 28)}</select>
          <span class="hint" style="margin:0">到</span>
          <select id="t-to" class="select">${opts(state.to, 29)}</select>
        </div>`;
    }
    head += coverageHint(ST.date);
  }
  const nFilm = new Set(list.map(s => s.f)).size;
  return `${chips}${head}
    <p class="hint" style="margin:4px 4px 8px">${list.length ? `${nFilm} 部電影、${list.length} 場（已開演的不列出）` : ''}</p>
    ${list.length ? `<div class="list show-list">${showRows(list)}</div>` : '<div class="empty">這個時段沒有還沒開演的場次</div>'}
    ${CREDIT}`;
}

/* ----- 第四區：找特殊廳 ----- */
// 各影城寫法不同（IMAX版、TITAN廳、ULTRA 4DX…），歸成同一類
const HALL_KEYS = [
  [/Dolby ?Cinema/i, 'Dolby Cinema'], [/IMAX/i, 'IMAX'], [/ULTRA ?4DX/i, 'ULTRA 4DX'], [/4DX/i, '4DX'], [/SCREEN ?X/i, 'ScreenX'], [/MX4D/i, 'MX4D'], [/D-?BOX/i, 'D-BOX'],
  [/TITAN/i, 'TITAN'], [/Gold ?Class/i, 'Gold Class'],
  // 杜比視界＋全景聲（秀泰 DVA、新光 Dolby Vision+Atmos）和只有全景聲的杜比 ATMOS 廳分開
  [/DVA|Dolby ?Vision|杜比視界/i, 'Dolby Vision+Atmos'], [/杜比|Dolby|ATMOS/i, '杜比 ATMOS'], [/LED/i, 'LED'],
  [/丹普/, '丹普'], [/BOOM/i, 'BOOM'], [/LUXE/i, 'LUXE'], [/VIP|頭等/i, 'VIP'], [/至尊/, '至尊廳'], [/金鑽|貴賓廳/, '金鑽貴賓廳'], [/巨幕/, '巨幕'], [/INFINITY ?VISION|^IV\b/i, 'INFINITY VISION'],
  [/MUCROWN/i, 'MUCROWN'], [/REMMI/i, 'REMMI'],
  // 新光官網只標「B．O．X」：天母的 B.O.X. 是跟 OSIM 聯名的天王廳
  [/^B[.．]O[.．]X[.．]?$|OSIM|天王廳/i, 'BOX-OSIM 天王廳'],
];
const HALL_CATS = [
  ['大銀幕', ['IMAX', 'Dolby Cinema', 'TITAN', 'INFINITY VISION', 'ScreenX', 'LUXE', 'LED', '巨幕']],
  ['動感', ['4DX', 'ULTRA 4DX', 'MX4D', 'D-BOX']],
  ['音效', ['Dolby Vision+Atmos', '杜比 ATMOS', 'BOOM']],
  ['豪華座椅', ['Gold Class', 'MUCROWN', 'REMMI', '丹普', 'VIP', '至尊廳', '金鑽貴賓廳', 'BOX-OSIM 天王廳']],
];
// 特殊廳卡片的中文說明（不確定的寫保守一點）
const HALL_DESC = {
  IMAX: 'IMAX 大銀幕', 'Dolby Cinema': '杜比影院：杜比視界＋全景聲', TITAN: '威秀巨型銀幕', 'INFINITY VISION': '迪士尼認證大銀幕', ScreenX: '三面環繞銀幕', LUXE: 'RealD 巨幕＋杜比全景聲', LED: 'LED 直視銀幕', 巨幕: '大銀幕',
  '4DX': '動感座椅＋風、水等特效', 'ULTRA 4DX': '4DX＋三面環繞銀幕', MX4D: '動感座椅＋環境特效', 'D-BOX': '動感座椅',
  'Dolby Vision+Atmos': '杜比視界＋全景聲', '杜比 ATMOS': '杜比全景聲', BOOM: '強化音效廳',
  'Gold Class': '頂級沙發座椅＋餐飲', MUCROWN: '威秀頂級廳，座椅可調＋餐飲', REMMI: '芬蘭設計的人體工學椅', 丹普: '丹普記憶床墊座椅', VIP: 'VIP 座椅', 至尊廳: '豪華座椅', 金鑽貴賓廳: '國賓的電動沙發座椅',
  'BOX-OSIM 天王廳': '全廳按摩椅，AI 偵測身形、溫熱按摩',
};
const HALL_IMG = { 'INFINITY VISION': 'special-infinity', ScreenX: 'special-screenx', 'Dolby Vision+Atmos': 'special-dolby' };
const hallCat = k => (HALL_CATS.find(([, ks]) => ks.includes(k)) || ['其他'])[0];
function hallKey(v) {
  for (const [re, k] of HALL_KEYS) if (re.test(v)) return k;
  return v;
}
function hallStats(list) {
  const m = new Map();
  for (const s of list) {
    const keys = new Set(s.v.filter(v => verClass(v) === 'special').map(hallKey));
    for (const k of keys) m.set(k, (m.get(k) || 0) + 1);
  }
  return new Map([...m.entries()].sort((a, b) => b[1] - a[1]));
}
// 特殊廳的官方票價（scripts/prices.mjs 每月 1、15 號跟各影城官網對一次，data/prices.json）
// halls＝2D 全票、d3＝3D 全票（廳 → 影城 → 票價，套票是 [票價, 說明, 長片要不要加價]），long＝片長加價（影城 → [滿幾分鐘, 加多少, 之後每幾分鐘, 再加多少]）
const PR = { data: null, loading: false, at: 0 };
async function loadPrices() {
  if (await loadData(PR, 'prices.json', 6 * 3600e3, 600e3) && state.view === 'hall') render();
}
// 那一場的官方全票 [票價, 套票說明]：2D 或 3D 的票價，片長夠長的再加價（套票只有官網寫明的才加）
function showPrice(k, s) {
  const p = PR.data?.[s.v.includes('3D') ? 'd3' : 'halls']?.[k]?.[s.t];
  if (!p) return null;
  const [base, note, plus = !note] = [].concat(p), [from, add, step, more] = PR.data.long?.[s.t] || [], over = ST.data.filmById[s.f]?.runtime - from;
  return [plus && over >= 0 ? base + add + Math.floor(over / step) * more : base, note];
}
const NO_OWN_PRICE = 'INFINITY VISION';   // 這是大銀幕的認證標章，票價看那一場在哪個廳
// 卡片右下角：卡片上這些場次的全票，不一樣就寫範圍，都查不到寫「—」
function hallPrice(k, list) {
  if (!PR.data) return '';
  if (k === NO_OWN_PRICE) return '依影廳';
  const all = list.map(s => showPrice(k, s)).filter(Boolean);
  if (!all.length) return '—';
  const p = all.map(x => x[0]), lo = Math.min(...p), hi = Math.max(...p), note = all.every(x => x[1] === all[0][1]) && all[0][1];
  return `${note ? note + ' ' : ''}$${lo}${hi > lo ? '–' + hi : ''}`;
}
const priceTag = s => `<span class="hc-p ${s.includes('$') ? '' : 'none'}">${esc(s)}</span>`;
function renderHallView() {
  loadPrices();
  const wait = needData();
  if (wait) return wait;
  const now = Date.now();
  const up = upcoming();
  const stats = hallStats(up);
  if (!stats.size) return `<div class="empty">目前沒有特殊廳的場次</div>${CREDIT}`;
  // 兩層：上排分類（大銀幕、動感、音效、豪華座椅），下排該類的廳
  const cats = new Map();
  for (const [k, n] of stats) { const c = hallCat(k); cats.set(c, (cats.get(c) || 0) + n); }
  const catOrder = [...HALL_CATS.map(([c]) => c), '其他'].filter(c => cats.has(c));
  if (!catOrder.includes(state.hallCat)) state.hallCat = catOrder[0];
  const catHalls = [...stats.keys()].filter(k => hallCat(k) === state.hallCat);
  // 廳別可多選；一個都沒選就看這個分類的全部廳
  state.halls = (state.halls || []).filter(k => catHalls.includes(k));
  const picked = state.halls.length ? state.halls : catHalls;
  // 每張卡片有哪些場次；查不到票價的影城列在卡片下面，才不會以為卡片上的價錢每一間都一樣
  const on = new Map(catHalls.map(k => [k, []])), miss = new Map();
  for (const s of up) for (const k of showHalls(s)) on.get(k)?.push(s);
  if (PR.data) for (const [k, list] of on) if (k !== NO_OWN_PRICE) for (const s of list) if (!showPrice(k, s)) (miss.get(s.t) || miss.set(s.t, new Set()).get(s.t)).add(k);
  const missing = [...miss].map(([t, ks]) => `${shortTh(ST.data.theaterById[t]?.name)}（${[...ks].join('、')}）`).join('、');
  const chips = `<div class="chips">${catOrder.map(c => `<button class="chip ${c === state.hallCat ? 'on' : ''}" data-action="hall-cat" data-cat="${esc(c)}">${esc(c)} <span class="n">${cats.get(c)}</span></button>`).join('')}</div>
    <div class="hall-cards">${catHalls.map(k => `<button class="hcard ${state.halls.includes(k) ? 'on' : ''}" data-action="hall" data-hall="${esc(k)}">
        ${HALL_IMG[k] ? `<img class="hc-ico" src="assets/ui/${HALL_IMG[k]}.webp" alt="" aria-hidden="true">` : ''}
        <span class="hc-t">${esc(k)}</span><span class="hc-d">${esc(HALL_DESC[k] || '特殊廳')}</span>
        <span class="hc-b"><span class="hc-n">${stats.get(k)} 場</span>${priceTag(hallPrice(k, on.get(k)))}</span></button>`).join('')}</div>
    ${PR.data ? `<p class="hint hc-note">票價是官網全票，3D 和長片（150 分以上）的加價都算進去了，網路訂票的手續費另計。${missing ? `<br>還沒有票價：${esc(missing)}` : ''}</p>` : ''}`;
  const hallsOf = s => showHalls(s).filter(k => picked.includes(k));
  const mine = ST.data.shows.filter(s => hallsOf(s).length);
  const dates = stDates().filter(d => mine.some(s => s.d === d && s.start > now));
  pickDate(dates);
  const day = mine.filter(s => s.d === ST.date);
  const byFilm = new Map();
  for (const s of day) (byFilm.get(s.f) || byFilm.set(s.f, []).get(s.f)).push(s);
  const films = [...byFilm.entries()]
    .map(([fid, list]) => ({ fid, list, next: list.find(s => s.start > now) }))
    .sort((a, b) => (!!b.next - !!a.next) || (a.next?.start || 0) - (b.next?.start || 0));
  const cards = films.map(({ fid, list, next }) => {
    const f = ST.data.filmById[fid];
    const times = list.map(s => `<span class="tchip ${s.start <= now ? 'past' : ''}">${s.time}<small>${esc(shortTh(ST.data.theaterById[s.t]?.name))}</small>${picked.length > 1 ? `<small class="hl">${esc(hallsOf(s).join('/'))}</small>` : ''}</span>`).join('');
    return `<div class="fcard ${next ? '' : 'past'}" data-action="open-st" data-film="${esc(fid)}" data-date="${ST.date}" data-ver="_special">
        ${miniPoster(fid)}
        <div class="bd">
          <div class="ft">${esc(f?.title || '')} ${ratingBadge(f?.rating)}</div>
          <div class="fs">${esc([f?.runtime ? `${f.runtime} 分` : '', `${list.length} 場`].filter(Boolean).join(' · '))}</div>
          <div class="times">${times}</div>
        </div>
      </div>`;
  }).join('');
  const nTh = new Set(day.map(s => s.t)).size;
  return `${chips}${dateChips(dates)}
    <div class="sec-h"><b>${esc(state.halls.length ? state.halls.join('、') : `${state.hallCat}（全部）`)}</b><span>${nTh} 間影城 · ${day.length} 場</span></div>
    ${films.length ? cards : '<div class="empty">這天沒有場次</div>'}
    ${CREDIT}`;
}

/* ----- 第七區：找即將上映 ----- */
// 這一區：今天以前都沒有場次、之後才開始有場次的片
function laterFilms() {
  const t = today();
  const first = new Map();
  for (const s of ST.data.shows) if (!first.has(s.f) || s.d < first.get(s.f)) first.set(s.f, s.d);
  // since 是抓資料時記下的「最早看到有場次的日期」：晚上只剩還沒開演的場次，今天已演完的片要靠它排除
  return [...first.entries()].filter(([fid, d]) => d > t && ST.data.filmById[fid] && !(ST.data.filmById[fid].since <= t))
    .map(([fid, d]) => {
      const list = ST.data.shows.filter(s => s.f === fid);
      return { f: ST.data.filmById[fid], d, n: list.length, ths: new Set(list.map(s => s.t)).size, firstDay: list.filter(s => s.d === d).length,
        halls: [...hallStats(list).keys()].slice(0, 3) };
    })
    .sort((a, b) => a.d.localeCompare(b.d) || b.n - a.n);
}
// 台灣還沒上映的片（TMDB，台灣院線上映日期）：明天起到三個月後的月底。總表裡就有（applyTmdb），總表讀不到才用手機上的金鑰抓，一天一次
const SOON = { list: null, t: 0, loading: false, error: null, ...load(LS.soon, {}) };
const s2t = x => (window.S2T || (y => y))(x);
function soonEnd() {   // 三個月後那個月的最後一天（每個月份都是完整的）
  const n = new Date();
  return ymd(new Date(n.getFullYear(), n.getMonth() + 4, 0));
}
async function loadSoon() {
  if (SOON.loading || TM.wait || !getKey() || resting(SOON) || (SOON.list && Date.now() - SOON.t < 86400e3)) return;
  SOON.loading = true; SOON.error = null;
  try {
    const t = today(), end = soonEnd();
    // 有指定 region 時，TMDB 用（也回傳）台灣的上映日期；2|3＝院線（小規模＋正式）
    const get = page => tmdb('/discover/movie', { region: 'TW', with_release_type: '2|3', 'release_date.gte': t, 'release_date.lte': end, sort_by: 'popularity.desc', page });
    const p1 = await get(1);
    const rest = await Promise.all(Array.from({ length: Math.min(p1.total_pages || 1, 12) - 1 }, (_, i) => get(i + 2).catch(() => ({ results: [] }))));
    const old = new Map((SOON.list || []).map(m => [m.id, m]));
    const seen = new Set();
    const list = [p1, ...rest].flatMap(p => p.results || [])
      .filter(m => m.release_date > t && m.release_date <= end && !seen.has(m.id) && seen.add(m.id))
      .map(({ id, title, original_title, original_language, poster_path, release_date, popularity }) => swapZh({ id, title, original_title, original_language, poster_path, release_date, popularity }))
      .sort((x, y) => x.release_date.localeCompare(y.release_date) || y.popularity - x.popularity);
    // 還沒有中文片名的：上次找過的直接用，其他的再去找（一次 6 部）；最多等 2 秒就先顯示，晚到的直接補在畫面上
    const todo = [];
    for (const m of list) {
      const o = old.get(m.id);
      if (o) Object.assign(m, { rt: o.rt, cert: o.cert, im: o.im, ct: o.ct });   // 片長、分級先用上次查到的，看到那個月份時再更新
      if (!zhOk(m)) { if (o && zhOk(o)) m.title = o.title; else todo.push(m); }
      m.title = s2t(m.title);
    }
    let late = false;
    const worker = async () => {
      for (let m; (m = todo.shift());) { await ensureZh(m); m.title = s2t(m.title); if (late) patchSoon(m); }
    };
    const fix = Promise.all(Array.from({ length: 6 }, worker));
    await Promise.race([fix, new Promise(r => setTimeout(r, 2000))]);
    late = true;
    SOON.list = list; SOON.t = Date.now();
    fix.then(saveSoon);
  } catch (e) { SOON.error = e; SOON.errT = Date.now(); }
  SOON.loading = false;
  if (state.view === 'soon') render();
}
function saveSoon() { save(LS.soon, { list: SOON.list, t: SOON.t }); }

// 分級、片長：開眼（scripts/soon.mjs 每 6 小時更新，data/soon.json）優先，沒有再用 TMDB 的台灣分級
const SF = { data: null, at: 0, loading: false };
async function loadSoonInfo() {
  if (await loadData(SF, 'soon.json', 3600e3, 600e3)) (SOON.list || []).forEach(patchSoon);
}
// 開眼編號的數字部分就是 IMDb 編號（少數不是，改用片名比對，上映日期要相近，避免對到同名的片）
function soonInfo(m) {
  const list = SF.data?.films;
  if (!list) return null;
  const im = +String(m.im || '').replace(/\D/g, '');
  const zh = normTitle(m.title), en = normTitle(m.original_title);
  return (im && list.find(f => +f.id.replace(/\D/g, '') === im))
    || list.find(f => Math.abs(new Date(f.release) - new Date(m.release_date)) < 45 * 86400e3 && (normTitle(f.title) === zh || (f.en && normTitle(f.en) === en))) || null;
}
// TMDB 的台灣分級寫法不一：0+、6+、12+、15+、18+，或 G、P、PG12…、中文
function twCert(c) {
  const x = String(c || '').toUpperCase().replace(/[\s\-_+級]/g, '');
  return { 0: '普遍級', G: '普遍級', 普: '普遍級', 普遍: '普遍級', 6: '保護級', P: '保護級', PG: '保護級', 護: '保護級', 保護: '保護級',
    12: '輔12級', PG12: '輔12級', F2: '輔12級', 輔12: '輔12級', 15: '輔15級', PG15: '輔15級', F5: '輔15級', 輔15: '輔15級', 18: '限制級', R: '限制級', R18: '限制級', 限: '限制級', 限制: '限制級' }[x] || '';
}
const twReleases = d => (d.release_dates?.results || []).find(r => r.iso_3166_1 === 'TW')?.release_dates || [];
// 台灣上映日：正式院線（3）優先，再來小規模上映（2），都沒有就用第一筆
const twRelease = d => { const r = twReleases(d); return (r.find(x => x.type === 3) || r.find(x => x.type === 2) || r[0])?.release_date?.slice(0, 10) || ''; };
// 片長、台灣分級、IMDb 編號：只查畫面上這個月份的片（一次 6 部），一部一天查一次
const soonAsked = new Set();
async function enrichSoon(list) {
  if (TM.wait || !getKey()) return;
  const todo = list.filter(m => !soonAsked.has(m.id) && !(Date.now() - m.ct < 20 * 3600e3));
  if (!todo.length) return;
  todo.forEach(m => soonAsked.add(m.id));
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let m; (m = todo.shift());) {
      try {
        const d = await tmdb(`/movie/${m.id}`, { append_to_response: 'release_dates' });
        m.rt = d.runtime || 0; m.im = d.imdb_id || ''; m.cert = twReleases(d).map(x => twCert(x.certification)).find(Boolean) || ''; m.ct = Date.now();
      } catch { soonAsked.delete(m.id); }
      patchSoon(m);
    }
  }));
  saveSoon();
}
const soonOrig = m => m.original_title && m.original_title !== m.title ? m.original_title : '';
const soonMeta = m => { const rt = soonInfo(m)?.runtime || m.rt; return [langOf(m.original_language), rt ? `${rt}分` : ''].filter(Boolean).join(' · ') || ' '; };
function soonBadge(m) {
  const r = soonInfo(m)?.rating || m.cert, s = RATING_SHORT[r];
  if (s) return `<span class="rb rate r-${s.replace(/\d+/, '')}">${s}</span>`;
  return m.cert == null || !SF.data ? '' : '<span class="rb rate r-none">尚未分級</span>';   // 兩邊都查過了才寫
}
function soonCard(m, date) {
  return `<button class="pcard" data-action="detail" data-id="${m.id}">
        <div class="poster">${m.poster_path ? posterImg(m.poster_path) : `<div class="noimg ph">${PH_ICO}</div>`}<span class="s-rb">${soonBadge(m)}</span></div>
        <div class="name">${esc(m.title)}</div>
        <div class="meta s-or">${esc(soonOrig(m) || ' ')}</div>
        <div class="meta s-lg">${esc(soonMeta(m))}</div>
        <div class="meta"><b class="score">${date}上映</b></div>
      </button>`;
}
// 晚到的片名、語言片長、分級直接補在畫面上的卡片，不重畫（海報不會閃）
function patchSoon(m) {
  const c = state.view === 'soon' && $(`#view .soon-grid .pcard[data-action="detail"][data-id="${m.id}"]`);
  if (!c) return;
  $('.name', c).textContent = m.title; $('.s-or', c).textContent = soonOrig(m) || ' '; $('.s-lg', c).textContent = soonMeta(m); $('.s-rb', c).innerHTML = soonBadge(m);
}
function renderSoonView() {
  const wait = needData();
  if (wait) return wait;
  const wd = '日一二三四五六';
  const fmt = d => { const x = new Date(d + 'T00:00:00'); return `${x.getMonth() + 1}/${x.getDate()}（${wd[x.getDay()]}）`; };
  const none = !SOON.list && !TM.wait && !getKey();      // 清單讀不到，也沒有金鑰可以自己抓
  const tab = state.soonTab || (none ? 'tc' : 'tw');
  const seg = `<div class="seg">${[['tw', '台灣即將上映'], ['tc', `${areaName()}之後才有場次`]].map(([v, t]) => `<button class="${tab === v ? 'on' : ''}" data-action="soon-tab" data-v="${v}">${t}</button>`).join('')}</div>`;
  // 每一部：{ d 日期, html 海報卡 }
  let items = [], body = '', hint;
  if (tab === 'tc') {
    ensureRatings();
    items = laterFilms().map(x => ({ d: x.d, html: () => posterCard(filmSummary(x.f.id, ST.data.shows.filter(s => s.f === x.f.id && s.d === x.d)), { dateNote: `<b class="score">${fmt(x.d)}起</b> · ${x.ths} 間` }) }));
    if (!items.length) body = '<div class="empty">目前沒有之後才開始的場次</div>';
    hint = `來自${areaName()}各影城已公布的場次，點了看場次。`;
  } else if (none) {
    body = '<p class="hint">台灣即將上映的清單載入不到，請稍後再試。</p>';
  } else {
    ensureRatings();
    loadSoon();
    loadSoonInfo();
    const t = today();
    // 全台同一份清單：已經開賣的片也照列（以前會扣掉這一區有場次的片，換城市數量就不一樣）
    items = (SOON.list || []).filter(m => m.release_date > t).map(m => ({ d: m.release_date, m, html: () => soonCard(m, fmt(m.release_date)) }));
    if (!items.length) body = SOON.list ? '<div class="empty">目前沒有其他即將上映的片</div>'
      : SOON.error ? `<p class="hint" style="color:var(--red)">${esc(errText(SOON.error))}</p>` : '<div class="spinner"></div>';
    hint = `日期是 TMDB 的台灣上映日期，可能會再變動，點了看電影介紹。分級通常上映前一兩週才公布，還查不到的標「尚未分級」。這份清單全台相同，已經開賣的片點進去可以看${areaName()}場次。`;
  }
  // 月份：只列有片的月份；選的月份這一頁沒有片時，看最近的月份
  const months = [...new Set(items.map(x => x.d.slice(0, 7)))].sort();
  const mon = months.includes(state.soonMonth) ? state.soonMonth : months[0];
  const list = items.filter(x => x.d.startsWith(mon));
  if (tab === 'tw' && list.length) enrichSoon(list.map(x => x.m));
  const chips = months.length ? `<div class="chips">${months.map(m => `<button class="chip ${m === mon ? 'on' : ''}" data-action="soon-month" data-v="${m}">${+m.slice(5)}月 <span class="n">${items.filter(x => x.d.startsWith(m)).length}</span></button>`).join('')}</div>` : '';
  return `${seg}${chips}
    ${body || `<div class="pgrid soon-grid">${list.map(x => x.html()).join('')}</div>`}
    ${hint ? `<p class="hint">${hint}</p>` : ''}
    ${CREDIT}`;
}

/* ----- 第五區：找好評 ----- */
// 這一區的片 → TMDB 海報、評分。總表裡就有（applyTmdb）；總表沒有的片才用手機上的金鑰搜尋片名，3 天更新一次
const RT = { cache: load(LS.rate, {}), running: false, done: 0, total: 0, error: null };
const RATE_TTL = 3 * 86400e3, NONE_TTL = 86400e3;
function rateOf(fid) {
  const c = RT.cache[fid];
  if (!c) return null;
  if (!c.none && (c.pop == null || c.g == null)) return null;
  if (Date.now() - c.t > (c.none ? NONE_TTL : RATE_TTL)) return null;
  return c;
}
async function tmdbMatch(f) {
  const q = f.title.replace(/\s*[（(][^（）()]{1,2}語版[）)]$/, '').replace(/\s*(數位修復版?|4K.*修復版?|經典重映|重映版?|特別場|現場直播|LIVE.*)$/i, '').trim() || f.title;
  const data = await tmdb('/search/movie', { query: q, region: 'TW', include_adult: 'false' });
  const rs = data.results || [];
  const n = normTitle(q);
  const year = new Date().getFullYear();
  const recent = r => !r.release_date || Math.abs(+r.release_date.slice(0, 4) - year) <= 1;
  const r = rs.find(r => normTitle(r.title) === n && recent(r)) || rs.find(r => normTitle(r.title) === n)
    || rs.find(r => normTitle(r.original_title) === n) || rs.find(recent) || rs[0];
  return r ? { id: r.id, v: r.vote_average || 0, n: r.vote_count || 0, p: r.poster_path || '', pop: r.popularity || 0, g: r.genre_ids || [], ol: r.original_language || '', t: Date.now() } : { none: 1, t: Date.now() };
}
function saveRates() {
  for (const k in RT.cache) if (Date.now() - RT.cache[k].t > 60 * 86400e3) delete RT.cache[k];   // 早就下檔的片
  save(LS.rate, RT.cache);
}
async function ensureRatings() {
  if (RT.running || TM.wait || resting(RT) || !ST.data || !getKey()) return;
  const data = ST.data;
  const fids = [...new Set(upcoming().map(s => s.f))].filter(fid => !rateOf(fid));
  if (!fids.length) return;
  RT.running = true; RT.done = 0; RT.total = fids.length; RT.error = null; RT.errT = 0;
  let lastPaint = 0;
  const worker = async () => {
    while (fids.length && !RT.error && ST.data === data) {      // 換了區域就停，改查那一區的片
      const fid = fids.shift();
      try { RT.cache[fid] = await tmdbMatch(data.filmById[fid]); }
      catch (e) { RT.errT = Date.now(); if (TMDB_DOWN.includes(e.message)) RT.error = e; }
      RT.done++;
      if (state.view === 'film') patchPosters();
      else if (['rating', 'hot', 'soon'].includes(state.view) && Date.now() - lastPaint > 600) { lastPaint = Date.now(); render(); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  saveRates();
  RT.running = false;
  if (state.view === 'film') renderWhenIdle();
  else if (['rating', 'hot', 'home', 'soon'].includes(state.view)) render();
}
// 海報牆：把剛抓到的海報補進現有的卡片，不換掉整排（避免切斷滑動慣性）
function patchPosters() {
  document.querySelectorAll('.pcard[data-film]').forEach(card => {
    const r = RT.cache[card.dataset.film];
    const box = $('.poster', card);
    if (!r?.p || !box || $('img', box)) return;
    $('.noimg', box)?.remove();
    box.insertAdjacentHTML('afterbegin', posterImg(r.p));
  });
  const prog = $('#poster-prog');
  if (prog) prog.textContent = RT.running ? ` · 海報載入中 ${RT.done}/${RT.total}` : '';
}
// 第一次出現的海報淡入；已經顯示過的（重畫時）直接顯示，避免整排閃一下
const shownPosters = new Set();
window.posterShown = img => { img.classList.add('in'); shownPosters.add(img.dataset.p); };
const posterImg = p => shownPosters.has(p)
  ? `<img loading="lazy" decoding="async" src="${IMG}w342${esc(p)}" alt="">`
  : `<img class="fade" loading="lazy" decoding="async" data-p="${esc(p)}" src="${IMG}w342${esc(p)}" alt="" onload="posterShown(this)">`;
// 使用者正在滑動或捲動時先不要重畫
let lastScrollAt = 0;
document.addEventListener('scroll', () => { lastScrollAt = Date.now(); }, { capture: true, passive: true });
document.addEventListener('touchmove', () => { lastScrollAt = Date.now(); }, { passive: true });
let idleTimer = null;
function renderWhenIdle() {
  clearTimeout(idleTimer);
  const wait = 900 - (Date.now() - lastScrollAt);
  if (wait > 0) { idleTimer = setTimeout(renderWhenIdle, wait); return; }
  render();
}
// 補充評分（每天由 GitHub Actions 抓一次，scripts/ratings.mjs）：IMDb（OMDb）＋ PTT movie 版好評度
const XR = { data: null, loading: false };
async function loadExtraRatings() {
  if (!await loadData(XR, 'ratings.json', 3600e3, 600e3)) return;
  if (state.view === 'film') renderWhenIdle();                                  // 海報角落的分數
  else if (['rating', 'hot', 'soon'].includes(state.view)) render();
  patchRateBox();
}
// 全國票房（scripts/boxoffice.mjs 每天檢查官方開放資料，存成 data/boxoffice.json）
const BO = { data: null, loading: false, at: 0 };
async function loadBoxOffice() {
  if (await loadData(BO, 'boxoffice.json', 3600e3, 600e3) && state.view === 'rating' && state.rateTab === 'box') render();
}
const mcClass = v => v >= 61 ? 'mc good' : v >= 40 ? 'mc mid' : 'mc bad';   // Metacritic 慣用的綠／黃／紅
// 「下一場」獨立一格：點了開時刻表
// 票房榜上這一區沒在演的片：海報在總表裡；總表沒有的才用手機上的金鑰，以片名＋上映年份到 TMDB 找（存起來，下次不用再查）
const BOP = { cache: null, queue: [], pending: new Set(), running: false };
function boPosterOf(f) {
  if (f.tc && RT.cache[f.tc.fid]?.p) return RT.cache[f.tc.fid].p;
  BOP.cache ||= load(LS.boPoster, {});
  const k = `${f.name}|${f.release}`;
  const c = BOP.cache[k];
  if (c?.p || (c && Date.now() - c.at < MISS_TTL)) return c.p;   // 舊版只存海報字串：重查一次，順便拿到 TMDB 編號
  if (getKey() && !TM.wait && !BOP.pending.has(k)) { BOP.pending.add(k); BOP.queue.push({ k, f }); }
  return '';
}
async function boSearch(f) {
  const q = f.name.replace(/\s*(數位修復版?|4K.*修復版?|經典重映|重映版?)$/, '').trim() || f.name;
  const y = +f.release.slice(0, 4);
  const rs = (await tmdb('/search/movie', { query: q, region: 'TW', include_adult: 'false' })).results || [];
  const n = normTitle(q);
  const near = r => r.release_date && Math.abs(+r.release_date.slice(0, 4) - y) <= 1;
  const r = rs.find(r => normTitle(r.title) === n && near(r)) || rs.find(r => normTitle(r.title) === n) || rs.find(near) || rs[0];
  return { p: r?.poster_path || '', id: r?.id || 0, at: Date.now() };
}
// 這一區沒在演的片：點了也開電影介紹（用 TMDB 編號）
async function openBoInfo(k) {
  BOP.cache ||= load(LS.boPoster, {});
  const f = BO.data?.films.find(x => `${x.name}|${x.release}` === k);
  if (!f) return;
  const still = askTicket();
  if (!BOP.cache[k]?.id && TM.wait) { toast('查詢中…'); await TM.first; if (!still()) return; }
  const known = TM.data?.box[k];
  if (!BOP.cache[k]?.id && !known && getKey()) {
    toast('查詢中…');
    try { BOP.cache[k] = await boSearch(f); save(LS.boPoster, BOP.cache); }
    catch (e) { if (still()) toast(errText(e)); return; }
    if (!still()) return;
  }
  const id = BOP.cache[k]?.id;
  if (id) openDetail(id); else toast(noInfo(known));
}
async function runBoPosters() {
  if (BOP.running || !BOP.queue.length || resting(BOP)) return;
  BOP.running = true; BOP.errT = 0;
  let lastPaint = 0;
  while (BOP.queue.length) {
    const { k, f } = BOP.queue.shift();
    try {
      BOP.cache[k] = await boSearch(f);
    } catch (e) {                   // 沒查成不是「找不到」：不要記下來，晚點再排進來查
      BOP.errT = Date.now(); BOP.pending.delete(k);
      if (TMDB_DOWN.includes(e.message)) { BOP.queue.length = 0; BOP.pending.clear(); break; }
    }
    if (state.view === 'rating' && state.rateTab === 'box' && Date.now() - lastPaint > 500) { lastPaint = Date.now(); save(LS.boPoster, BOP.cache); render(); }
  }
  save(LS.boPoster, BOP.cache);
  BOP.running = false;
  if (state.view === 'rating' && state.rateTab === 'box') render();
}
// 前三名：立體金銀銅獎牌（紅緞帶），跟首頁圖示同一套
const medal = n => `<img class="medal" src="assets/3d/rank${n}.webp" alt="第 ${n} 名">`;
// 票房榜：下一場膠囊（點了開時刻表）
function nextPill(fid, nx, ths) {
  const [, m, d] = nx.d.split('-').map(Number);
  const day = nx.d === today() ? '今天' : `${m}/${d}`;
  return `<button class="next-pill" data-action="open-st" data-film="${esc(fid)}"><span class="np-t"><em>下一場 <b>${day} ${nx.time}</b></em> <em class="np-s">${areaName()} ${ths} 間</em></span>${ico('right', 'np-a')}</button>`;
}
function nextCell(fid, nx, ths, compact = false) {
  const [, m, d] = nx.d.split('-').map(Number);
  const day = nx.d === today() ? '今天' : `${m}/${d}`;
  // compact：放在評分格子旁邊（找好評），日期移到小字，時間大字
  if (compact) return `<button class="next-cell compact" data-action="open-st" data-film="${esc(fid)}">
      <span class="nc-main"><span class="k">下一場・${day}</span><span class="v">${nx.time}</span><span class="k">${areaName()} ${ths} 間&nbsp;›</span></span>
    </button>`;
  return `<button class="next-cell" data-action="open-st" data-film="${esc(fid)}">
      ${ico('clock', 'nc-ico')}
      <span class="nc-main"><span class="k">下一場・${areaName()} ${ths} 間</span><span class="v">${day} ${nx.time}</span></span>
      ${ico('right', 'nc-arrow')}
    </button>`;
}
const fmtMoney = n => n >= 1e8 ? `${(n / 1e8).toFixed(2)} 億` : n >= 1e4 ? `${Math.round(n / 1e4).toLocaleString()} 萬` : `${n.toLocaleString()}`;
function renderBoxOffice() {
  loadBoxOffice();
  if (!BO.data) return BO.loading ? '<div class="spinner"></div>' : '<div class="empty">票房資料無法載入，請稍後再試</div>';
  // 對應這一區場次的片：片名一樣（忽略標點），或 TMDB 編號一樣（影城會在片名後面加「彩蛋版【末日模式】」之類的字；比對得不太有把握的不用）
  const byTitle = new Map(), byId = new Map(), sure = x => x?.id && !x.w ? x.id : 0;
  if (ST.data) {
    const up = upcoming();
    for (const fid of new Set(up.map(s => s.f))) {
      const x = { fid, next: up.find(s => s.f === fid), ths: new Set(up.filter(s => s.f === fid).map(s => s.t)).size }, id = sure(TM.data?.films[fid]);
      byTitle.set(normTitle(ST.data.filmById[fid].title), x);
      if (id && !(byId.get(id)?.ths >= x.ths)) byId.set(id, x);
    }
  }
  const all = BO.data.films.map(f => ({ ...f, tc: byTitle.get(normTitle(f.name)) || byId.get(sure(TM.data?.box[`${f.name}|${f.release}`])) }));
  const hasWeek = all.some(f => f.week != null);
  const sorted = [...all].sort((a, b) => hasWeek ? (b.week ?? -1) - (a.week ?? -1) || b.total - a.total : b.total - a.total);
  // 本週票房（全國，這一期有賣票的片）依本週排；這一區上映中（這一區有場次的片）、全部依累計排
  const byTotal = [...all].sort((a, b) => b.total - a.total);
  const scope = state.boScope || 'week';
  const weekList = hasWeek ? sorted.filter(f => f.week > 0) : sorted;
  const list = (scope === 'tc' ? byTotal.filter(f => f.tc) : scope === 'all' ? byTotal : weekList).slice(0, 50);
  const chips = `<div class="chips">${[['week', '本週票房', weekList.length], ['tc', `${areaName()}上映中`, sorted.filter(f => f.tc).length], ['all', '全部（近半年上映）', all.length]].map(([v, t, n]) => `<button class="chip ${v === scope ? 'on' : ''}" data-action="bo-scope" data-v="${v}">${t} <span class="n">${n}</span></button>`).join('')}</div>`;
  const [, em, ed] = BO.data.end.split('-').map(Number);
  // 橫向票房量條：跟這個列表第一名比
  const byWeek = scope === 'week' && hasWeek;
  const top = Math.max(1, ...list.map(f => byWeek ? f.week || 0 : f.total));
  const row = (f, i) => {
    const p = boPosterOf(f);
    const [, rm, rd] = f.release.split('-').map(Number);
    // 這一區沒在演的片：同一個位置放灰色膠囊，下半部不會空著
    const wk = Math.max(1, Math.floor((Date.now() - new Date(f.release + 'T00:00:00')) / 7 / 86400e3) + 1);
    const stLine = f.tc ? nextPill(f.tc.fid, f.tc.next, f.tc.ths) : `<span class="next-pill off"><span class="np-t"><em>上映第 ${wk} 週・</em><em>${areaName()}沒有場次</em></span><span class="np-i">介紹</span>${ico('right', 'np-a')}</span>`;
    const val = byWeek ? f.week || 0 : f.total;
    return `<div class="bo-row ${i < 3 ? 'top' : ''}" ${f.tc ? `data-action="film-info" data-fallback="st" data-film="${esc(f.tc.fid)}"` : `data-action="bo-info" data-k="${esc(`${f.name}|${f.release}`)}"`}>
        <div class="bo-poster">${p ? `<img loading="lazy" src="${IMG}w342${esc(p)}" alt="">` : `<span>${esc(f.name)}</span>`}
          ${i < 3 ? medal(i + 1) : `<span class="rank">${i + 1}</span>`}</div>
        <div class="grow">
          <div class="t">${esc(f.name)}</div>
          <div class="s">${esc([f.country, `${rm}/${rd} 上映`, f.theaters ? `${f.theaters} 家戲院` : ''].filter(Boolean).join(' · '))}</div>
          <div class="bo-money">${f.week != null ? `<span><small>本週</small> ${fmtMoney(f.week)}</span>` : ''}<span><small>累計</small> ${fmtMoney(f.total)}</span></div>
          <div class="bo-bar"><i style="width:${Math.max(2, Math.round(val / top * 100))}%"></i></div>
          ${stLine}
        </div>
      </div>`;
  };
  return `${chips}
    <p class="hint" style="margin-top:0;text-wrap:balance">全國票房（新台幣）・官方 ${em}/${ed} 公布的最新一期${scope === 'all' ? '，近半年上映的片依累計票房排序' : scope === 'tc' ? `，${areaName()}有場次的片依累計票房排序` : scope === 'week' && !hasWeek ? '。本週票房要等官方下一次公布才算得出來，目前先依累計票房排序' : hasWeek ? '，依本週票房排序' : '，依累計票房排序'}</p>
    ${list.length ? `<div class="bo-list">${list.map(row).join('')}</div>` : '<div class="empty">沒有符合的電影</div>'}${(setTimeout(runBoPosters), '')}
    <p class="hint">資料來源：國家影視聽中心「全國電影票房統計」政府開放資料，官方大約每週公布一次。${hasWeek ? '本週票房由兩次公布的累計票房相減算出。' : ''}片名自動比對${areaName()}場次，偶爾可能對不上。</p>`;
}
/* ----- 找好評：歷史經典（scripts/classics.mjs 約兩週用 IMDb 官方資料算前 250 名，存成 data/classics.json）----- */
const CL = { data: null, loading: false, at: 0 };
async function loadClassics() {
  if (await loadData(CL, 'classics.json', 6 * 3600e3, 3600e3) && state.view === 'rating' && state.rateTab === 'classic') render();
}
// 中文片名、TMDB 海報與編號：總表裡就有；總表沒有的才用手機上的金鑰，以 IMDb 編號到 TMDB 查（存在手機裡）
const CLZ = { cache: null, queue: [], pending: new Set(), running: false };
function clInfoOf(f) {
  CLZ.cache ||= load(LS.classic, {});
  const c = CLZ.cache[f.id];
  if (c?.id || (c && Date.now() - c.at < MISS_TTL)) return c;
  if (getKey() && !TM.wait && !CLZ.pending.has(f.id)) { CLZ.pending.add(f.id); CLZ.queue.push(f.id); }
  return null;
}
async function clFind(tt) {
  const j = await tmdb(`/find/${tt}`, { external_source: 'imdb_id' });
  const r = j.movie_results?.[0];
  return { t: r?.title || '', p: r?.poster_path || '', id: r?.id || 0, at: Date.now() };
}
async function runClassicInfo() {
  if (CLZ.running || !CLZ.queue.length || resting(CLZ)) return;
  CLZ.running = true; CLZ.errT = 0;
  let lastPaint = 0, stop = false;
  const worker = async () => {
    while (CLZ.queue.length && !stop) {
      const tt = CLZ.queue.shift();
      try { CLZ.cache[tt] = await clFind(tt); }
      catch (e) {                   // 沒查成不是「找不到」：不要記下來，晚點再排進來查
        CLZ.errT = Date.now(); CLZ.pending.delete(tt);
        if (TMDB_DOWN.includes(e.message)) { stop = true; CLZ.queue.length = 0; CLZ.pending.clear(); break; }
      }
      if (state.view === 'rating' && state.rateTab === 'classic' && Date.now() - lastPaint > 800) { lastPaint = Date.now(); save(LS.classic, CLZ.cache); render(); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  save(LS.classic, CLZ.cache);
  CLZ.running = false;
  if (state.view === 'rating' && state.rateTab === 'classic') render();
}
async function openClassic(tt) {
  const f = CL.data?.films.find(x => x.id === tt);
  if (!f) return;
  CLZ.cache ||= load(LS.classic, {});
  const still = askTicket();
  let late = false;                 // 查過才開網頁：iPhone 會擋掉不是手指直接觸發的新視窗
  if (!CLZ.cache[tt]?.id && TM.wait) { late = true; toast('查詢中…'); await TM.first; if (!still()) return; }
  if (!CLZ.cache[tt]?.id && !TM.data?.classics[tt] && getKey()) {
    late = true; toast('查詢中…');
    try { CLZ.cache[tt] = await clFind(tt); save(LS.classic, CLZ.cache); }
    catch (e) { if (still()) toast(errText(e)); return; }
    if (!still()) return;
  }
  const id = CLZ.cache[tt]?.id;
  if (id) { openDetail(id); return; }
  const u = `https://www.imdb.com/title/${tt}/`;     // TMDB 沒有的開 IMDb；新視窗被擋掉就在原頁開
  if (!late) { window.open(u, '_blank', 'noopener'); return; }
  const w = window.open(u, '_blank');
  if (w) w.opener = null; else location.href = u;
}
const CL_DECADES = [['all', '全部'], ['2020', '2020 年代'], ['2010', '2010 年代'], ['2000', '2000 年代'], ['1990', '1990 年代'], ['old', '更早']];
function renderClassics() {
  loadClassics();
  if (!CL.data) return CL.loading ? '<div class="spinner"></div>' : '<div class="empty">經典榜還沒準備好，請稍後再試</div>';
  // 這一區正在上映的經典片（重映）：用 IMDb 編號對到這一區場次
  const tc = new Map();
  if (ST.data && XR.data?.films) {
    const up = upcoming();
    for (const fid of new Set(up.map(s => s.f))) {
      const tt = XR.data.films[fid]?.imdb?.id;
      if (tt) tc.set(tt, { fid, next: up.find(s => s.f === fid), ths: new Set(up.filter(s => s.f === fid).map(s => s.t)).size });
    }
  }
  const all = CL.data.films.map((f, i) => ({ ...f, rank: i + 1, tc: tc.get(f.id) }));
  const dec = state.clDecade || 'all';
  const inDec = (f, d) => d === 'all' || (d === 'old' ? f.y < 1990 : f.y >= +d && f.y < +d + 10);
  const list = all.filter(f => inDec(f, dec));
  const chips = `<div class="chips">${CL_DECADES.map(([v, t]) => `<button class="chip ${v === dec ? 'on' : ''}" data-action="cl-dec" data-v="${v}">${t} <span class="n">${all.filter(f => inDec(f, v)).length}</span></button>`).join('')}</div>`;
  const cell = (k, v, cls, sub, url) => !v && url
    ? `<a class="rc na link" data-action="ext" href="${esc(url)}" target="_blank" rel="noopener"><div class="k">${k}<span class="arr">›</span></div><div class="v">—</div></a>`
    : `<div class="rc ${v ? '' : 'na'}"><div class="k">${k}</div><div class="v ${v ? cls : ''}">${v || '—'}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  const row = (f, i) => {
    const z = clInfoOf(f);
    const name = z?.t || f.en;
    const q = encodeURIComponent(f.en);
    const img = z?.p ? posterImg(z.p) : `<div class="noimg">${esc(name)}</div>${f.poster ? `<img loading="lazy" src="${esc(f.poster)}" alt="" style="position:relative" onerror="this.remove()">` : ''}`;
    const meta = [f.y, (f.c || []).join('、'), f.min ? `${f.min} 分鐘` : '', f.g.slice(0, 2).join('・')].filter(Boolean).join(' · ');
    const rk = f.rank;
    return `<div class="rate-item pcard ${rk <= 3 ? 'top' : ''}" ${f.tc ? `data-action="film-info" data-fallback="st" data-film="${esc(f.tc.fid)}"` : `data-action="cl-info" data-id="${esc(f.id)}"`}>
        <div class="poster">${img}
          ${rk <= 3 ? medal(rk) : `<span class="rank">${rk}</span>`}
        </div>
        <div class="ri-body">
          <div class="t">${esc(name)}</div>
          <div class="s">${z?.t && z.t !== f.en ? `${esc(f.en)}<br>` : ''}${esc(meta)}</div>
          <div class="rgrid">
            ${cell('IMDb', f.v.toFixed(1), 'score imdb', `${num(f.n)} 人`)}
            ${cell('爛番茄', f.tom != null && `${ico('tomato', 'tomato')}${f.tom}%`, `rt ${f.tom >= 60 ? 'fresh' : 'rotten'}`, '', `https://www.rottentomatoes.com/search?search=${q}`)}
            ${cell('Metacritic', f.mc != null && `${f.mc}`, mcClass(f.mc), '', `https://www.metacritic.com/search/${q}/?category=2`)}
            ${f.tc ? nextCell(f.tc.fid, f.tc.next, f.tc.ths, true) : cell('上映年份', String(f.y), 'year', f.y ? `${new Date().getFullYear() - f.y} 年前` : '')}
          </div>
        </div>
      </div>`;
  };
  const busy = CLZ.running && CLZ.queue.length ? `<p class="hint">正在查中文片名與海報… 剩 ${CLZ.queue.length} 部</p>` : '';
  return `${chips}${busy}
    ${list.length ? `<div class="rate-list">${list.map(row).join('')}</div>` : '<div class="empty">沒有符合的電影</div>'}${(setTimeout(runClassicInfo), '')}
    <p class="hint">IMDb 史上評分最高的 250 部電影（評分人數 ${num(CL.data.minVotes || 25000)} 人以上），排名用加權分數，跟 IMDb Top 250 的做法一樣：評分人數少的片會往平均拉，避免少數人灌高分，所以偶爾分數高的反而排後面。約兩週更新一次（${fmtUpd(CL.data.updated)}）。${areaName()}有在重映的會顯示下一場。</p>
    <p class="credit">評分資料來自 IMDb 官方資料集（個人非商業用途）、爛番茄與 Metacritic（OMDb）；中文片名與海報來自 TMDB。</p>`;
}
const MIN_VOTES = 10, PTT_MIN = 5;
function scoresOf(fid) {
  const r = rateOf(fid), x = XR.data?.films?.[fid] || {};
  const tmdb = r && !r.none && r.n >= MIN_VOTES ? r : null;
  const imdb = x.imdb?.v && x.imdb.n >= MIN_VOTES ? x.imdb : null;
  const ptt = x.ptt?.n >= PTT_MIN ? x.ptt : null;
  const rt = Number.isFinite(x.imdb?.rt) ? x.imdb.rt : null;
  const mc = Number.isFinite(x.imdb?.mc) ? x.imdb.mc : null;
  return { tmdb, imdb, rt, mc, ptt, score: imdb?.v ?? tmdb?.v ?? null };   // IMDb 為主（評分人數多），沒有才用 TMDB
}
function renderRatingView() {
  const tabs = `<div class="seg">${[['rating', `${ico('star')} 好評`], ['box', `${ico('chart')} 票房`], ['classic', `${ico('film')} 經典`]].map(([v, t]) => `<button class="${(state.rateTab || 'rating') === v ? 'on' : ''}" data-action="rate-tab" data-v="${v}">${t}</button>`).join('')}</div>`;
  if (state.rateTab === 'box') return tabs + renderBoxOffice();
  if (state.rateTab === 'classic') return tabs + renderClassics();
  return tabs + renderRatingList();
}
function renderRatingList() {
  loadExtraRatings();
  if (!XR.data && !TM.data && !getKey()) return XR.loading || TM.wait ? '<div class="spinner"></div>' : noDataHTML();
  const wait = needData();
  if (wait) return wait;
  ensureRatings();
  const up = upcoming();
  const films = [...new Set(up.map(s => s.f))].map(fid => ({ f: ST.data.filmById[fid], r: rateOf(fid), sc: scoresOf(fid), next: up.find(s => s.f === fid), ths: new Set(up.filter(s => s.f === fid).map(s => s.t)).size }));
  // IMDb 和 TMDB 都是 10 分制：有 IMDb 用 IMDb，沒有就用 TMDB
  const rated = films.filter(x => x.sc.score != null).sort((a, b) => b.sc.score - a.sc.score);
  const shown = rated.filter(x => x.sc.score >= state.minRating);
  const unrated = films.filter(x => x.sc.score == null).sort((a, b) => (b.sc.ptt?.pct ?? -1) - (a.sc.ptt?.pct ?? -1));
  const levels = [0, 6, 7, 7.5, 8];
  const chips = `<div class="chips">${levels.map(l => `<button class="chip ${l === state.minRating ? 'on' : ''}" data-action="min-rating" data-v="${l}">${l ? `<i class="st">★</i> ${l} 以上` : '全部'} <span class="n">${rated.filter(x => x.sc.score >= l).length}</span></button>`).join('')}</div>`;
  // 每部片固定四格（TMDB、IMDb、爛番茄、PTT），沒有分數的格子顯示「—」，上下對齊比較好比
  const cell = (k, v, cls, sub, link) => !v && link
    ? `<a class="rc na link" data-action="ext" href="${esc(link.url)}" target="_blank" rel="noopener"><div class="k">${k}<span class="arr">›</span></div><div class="v">—</div>${link.fresh ? '<div class="sub">新片</div>' : ''}</a>`
    : `<div class="rc ${v ? '' : 'na'}"><div class="k">${k}</div><div class="v ${v ? cls : ''}">${v || '—'}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  const cells = (sc, f) => {
    const l = extLinks(f.id, f.title), fresh = isNewRelease(f.id);
    return [
    cell('IMDb', sc.imdb && sc.imdb.v.toFixed(1), 'score imdb', sc.imdb ? `${num(sc.imdb.n)} 人` : '', { url: l.imdb, fresh }),
    cell('TMDB', sc.tmdb && `<i class="st">★</i> ${sc.tmdb.v.toFixed(1)}`, 'score', sc.tmdb ? `${num(sc.tmdb.n)} 人` : ''),
    cell('爛番茄', sc.rt != null && `${ico('tomato', 'tomato')}${sc.rt}%`, `rt ${sc.rt >= 60 ? 'fresh' : 'rotten'}`, '', { url: l.rt, fresh }),
    cell('Metacritic', sc.mc != null && `${sc.mc}`, mcClass(sc.mc), '', { url: l.mc, fresh }),
    cell('PTT 好評', sc.ptt && `${sc.ptt.pct}%`, `ptt ${sc.ptt?.pct >= 70 ? 'good' : sc.ptt?.pct < 40 ? 'bad' : ''}`, sc.ptt ? `${sc.ptt.n} 篇` : ''),
    ].join('');
  };
  const row = (x, i) => {
    const p = RT.cache[x.f.id]?.p;
    // 點海報、片名、評分 → 電影介紹；點最下面那行 → 時刻表
    return `<div class="rate-item pcard ${i != null && i < 3 ? 'top' : ''}" data-action="film-info" data-fallback="st" data-film="${esc(x.f.id)}">
        <div class="poster">${p ? posterImg(p) : `<div class="noimg ph">${PH_ICO}</div>`}
          <span class="info-pill" data-action="film-info" data-fallback="st" data-film="${esc(x.f.id)}">介紹</span>
          ${i != null ? (i < 3 ? medal(i + 1) : `<span class="rank">${i + 1}</span>`) : ''}
        </div>
        <div class="ri-body">
          <div class="t">${esc(x.f.title)} ${ratingBadge(x.f.rating)}</div>
          <div class="rgrid">${cells(x.sc, x.f)}${nextCell(x.f.id, x.next, x.ths, true)}</div>
        </div>
      </div>`;
  };
  const progress = RT.running ? `<p class="hint">正在比對 TMDB 評分… ${RT.done}/${RT.total}</p>`
    : RT.error ? `<p class="hint" style="color:var(--red)">${esc(errText(RT.error))}</p>` : '';
  return `${chips}${progress}
    ${shown.length ? `<div class="rate-list">${shown.map((x, i) => row(x, i)).join('')}</div>` : (RT.running ? '<div class="spinner"></div>' : '<div class="empty">沒有符合的電影</div>')}
    ${state.minRating === 0 && unrated.length ? `<div class="section-label">沒有 TMDB／IMDb 評分</div><div class="rate-list">${unrated.map(x => row(x)).join('')}</div>` : ''}
    <p class="hint">分數為 10 分制：以 IMDb 評分排序（評分人數多、比較準），還沒有 IMDb 分數的新片用 TMDB。PTT 好評度是 movie 版標題有「好雷／普雷／負雷」等標籤的心得文中，好雷（含普好雷）的比例，少於 ${PTT_MIN} 篇不顯示。爛番茄是影評新鮮度（60% 以上為新鮮），不是觀眾分數；Metacritic 是專業影評的加權平均（滿分 100，61 以上綠色）。IMDb、爛番茄、Metacritic、PTT 每 6 小時更新一次，新片通常晚 1–2 天才有分數，空格可以點開該網站直接看${XR.data ? `（${fmtUpd(XR.data.updated)}）` : ''}。片名自動比對，偶爾可能對錯片。</p>
    <p class="credit">電影資料來自 TMDB、IMDb、爛番茄與 Metacritic（OMDb）、PTT movie 版。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>`;
}
const fmtUpd = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${hhmm(d)}`; };

/* ----- 第六區：找熱門 ----- */
// Google 沒有公開搜尋次數，改用：這一區未來 7 天的排片數（影城會多排熱門片），或 TMDB 熱門度
function hotList() {
  const now = Date.now(), week = now + 7 * 86400e3;
  const m = new Map();
  for (const s of ST.data.shows) {
    if (s.start <= now || s.start > week) continue;
    let g = m.get(s.f);
    if (!g) m.set(s.f, g = { f: ST.data.filmById[s.f], n: 0, ths: new Set(), next: s, sp: 0 });
    g.n++; g.ths.add(s.t);
    if (s.v.some(v => verClass(v) === 'special')) g.sp++;
  }
  return [...m.values()].filter(g => g.f).sort((a, b) => b.n - a.n || b.ths.size - a.ths.size);
}
function renderHotView() {
  const wait = needData();
  if (wait) return wait;
  const byTmdb = state.hotBy === 'tmdb';
  let list = hotList();
  let note = `依${areaName()}各影城未來 7 天排了幾場排序。影城通常會幫熱門片排比較多場、開比較大的廳。`;
  let extra = '';
  if (byTmdb) {
    ensureRatings();
    const withPop = list.filter(g => rateOf(g.f.id)?.pop);
    if (!withPop.length && !TM.data && !getKey()) return chipsHot() + (TM.wait ? '<div class="spinner"></div>' : noDataHTML());
    const missing = list.length - withPop.length;
    list = withPop.sort((a, b) => rateOf(b.f.id).pop - rateOf(a.f.id).pop);
    note = 'TMDB 熱門度：依全球使用者在 TMDB 上的瀏覽、搜尋、收藏、評分等活躍度計算，每天更新。';
    extra = RT.running ? `<p class="hint">正在比對 TMDB… ${RT.done}/${RT.total}</p>` : (missing ? `<p class="hint">${missing} 部在 TMDB 找不到，沒有列出。</p>` : '');
  }
  const top = list[0] ? (byTmdb ? rateOf(list[0].f.id).pop : list[0].n) : 1;
  const total = list.length;
  if (!state.hotAll) list = list.slice(0, 20);
  const rows = list.map((g, i) => {
    const r = rateOf(g.f.id);
    const val = byTmdb ? r.pop : g.n;
    const nx = g.next;
    const [, mo, d] = nx.d.split('-').map(Number);
    const when = nx.d === today() ? nx.time : `${mo}/${d} ${nx.time}`;
    return `<div class="row hot-row ${i < 3 ? 'top3' : ''}" data-action="open-st" data-film="${esc(g.f.id)}">
        ${i < 3 ? `<div class="rank top">${medal(i + 1)}</div>` : `<div class="rank">${i + 1}</div>`}
        ${miniPoster(g.f.id, i < 3 ? 'w185' : 'w92')}
        <div class="grow">
          <div class="t">${esc(g.f.title)} ${ratingBadge(g.f.rating)}</div>
          <div class="s">${byTmdb ? `熱門度 ${Math.round(val).toLocaleString()} · ` : ''}${areaName()} ${g.ths.size} 間 · 7 天 ${g.n} 場${g.sp ? `<span class="nb">（特殊廳 ${g.sp}）</span>` : ''}</div>
          <div class="bar"><i style="width:${Math.max(4, Math.round(val / top * 100))}%"></i></div>
          <div class="s">下一場 ${when}${(v => v != null ? ` · <span class="score"><i class="st">★</i> ${v.toFixed(1)}</span>` : '')(scoresOf(g.f.id).score)}</div>
        </div>
        ${r?.id ? `<button class="info-btn" data-action="detail" data-id="${r.id}" aria-label="電影介紹">ⓘ</button>` : ''}
      </div>`;
  }).join('');
  return `${chipsHot()}<p class="hint" style="margin:0 4px 8px">${note}</p>${extra}
    ${list.length ? `<div class="list">${rows}</div>` : (RT.running ? '<div class="spinner"></div>' : '<div class="empty">沒有資料</div>')}
    ${!state.hotAll && total > 20 ? `<button class="more-btn" data-action="hot-all">顯示全部 ${total} 部</button>` : ''}
    ${byTmdb ? '<p class="credit">電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>' : CREDIT}`;
}
function chipsHot() {
  return `<div class="chips">${[['shows', `${areaName()}排片數`], ['tmdb', 'TMDB 熱門度']].map(([k, l]) => `<button class="chip ${state.hotBy === k ? 'on' : ''}" data-action="hot-by" data-v="${k}">${l}</button>`).join('')}</div>`;
}

const CREDIT = '<p class="credit">場次資料來自各影城官網與開眼電影網，實際場次以各影城官網為準。</p>';

/* ===== 設定 ===== */
function openSettings(push = true) {
  const el = $('#settings');
  if (el.hidden) {
    el.style.zIndex = ++sheetZ;
    // 設定頁也是一筆瀏覽紀錄：左滑返回時關掉設定，不會跑去換掉後面的頁面
    if (push) navPush({ ...navCur(), settings: 1, top: 'settings' });
  }
  el.hidden = false;
  document.body.style.overflow = 'hidden';
  const key = getKey();
  el.innerHTML = `<div class="sheet-bar solid safe-top">
      <span style="width:60px"></span><span class="ttl">設定</span>
      <button class="btn" style="background:none;color:var(--blue);padding:8px" data-action="close-settings">完成</button>
    </div>
    <div class="sheet-body">
      <div class="section-label">TMDB 金鑰${TM.data ? '（可以不填）' : ''}</div>
      <form class="form" id="key-form">
        <input class="input" id="key-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"
          placeholder="貼上 API 金鑰或讀取存取權杖" value="${esc(key)}">
        <button class="btn block" type="submit">儲存並測試</button>
      </form>
      ${TM.data ? '<p class="hint">海報、介紹、評分都已經由 GitHub 定時抓好，不填也能用。填了自己的金鑰，剛公布、還沒抓到的片會直接去 TMDB 查。</p>' : ''}
      <p class="hint">
        1. 到 <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener">themoviedb.org</a> 免費註冊<br>
        2. 登入後到 <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">設定 → API</a> 申請（用途選個人、非商業）<br>
        3. 複製「API 金鑰」或「API 讀取存取權杖」貼到上面<br>
        金鑰只存在這支手機的瀏覽器裡，不會上傳到任何地方。
      </p>
      <div id="key-status" class="hint"></div>

      <div class="section-label">在其他手機使用</div>
      <div class="list">
        <button class="row" style="width:100%;text-align:left" data-action="share-open"><span class="t grow">分享設定到其他手機</span><span class="chev">›</span></button>
        <button class="row" style="width:100%;text-align:left" data-action="import-open"><span class="t grow">從其他手機匯入</span><span class="chev">›</span></button>
      </div>
      <div id="sync-box"></div>

      <div class="section-label">資料</div>
      <div class="list">
        <button class="row" style="width:100%;text-align:left" data-action="clear-rate"><span class="t grow">重新載入海報和評分</span></button>
      </div>
      ${TM.data ? `<p class="hint">海報、介紹、TMDB 評分每兩小時更新一次（${fmtUpd(TM.data.updated)}）</p>` : ''}

      <p class="credit">電影查詢 · 個人使用<br>電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </div>`;
}
function closeSettings() {
  if ($('#settings').hidden) return;
  $('#settings').hidden = true;
  $('#settings').innerHTML = '';
  sheetClosed();
  render();
}

// 換金鑰：因為沒金鑰、金鑰錯誤停下來的查詢馬上重來
function setKey(k) {
  if (k) localStorage.setItem(LS.key, k); else localStorage.removeItem(LS.key);
  for (const job of [SOON, RT, BOP, CLZ]) job.errT = 0;
  render();
}
async function saveKey(value) {
  const status = $('#key-status'), k = value.trim();
  if (!k) { setKey(''); status.textContent = '已清除金鑰'; return; }
  status.textContent = '測試中…';
  let err = null;
  try { await tmdb('/configuration', {}, k); } catch (e) { err = e; }
  if (err?.message !== 'BAD_KEY') setKey(k);       // 先測再存：確定是錯的就不存，原來的金鑰留著
  status.innerHTML = err ? `<span style="color:var(--red)">${esc(errText(err))}</span>` : `<span style="color:var(--green)">${ico('check')} 金鑰可以使用</span>`;
}

/* ===== 分享設定到其他手機 ===== */
const SETUP_PREFIX = '#setup=';
const QR_MAX = 2300; // 超過就不產生 QR Code（太密手機掃不到）

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(code) {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
function makeSetupCode() {
  const p = { v: 1 };
  if (getKey()) p.k = getKey();
  return b64urlEncode(JSON.stringify(p));
}
function setupLink(code) {
  return location.origin + location.pathname + SETUP_PREFIX + code;
}
// 接受整個連結或只有設定碼
function parseSetup(text) {
  let code = String(text || '').trim();
  const i = code.indexOf(SETUP_PREFIX);
  if (i >= 0) code = code.slice(i + SETUP_PREFIX.length);
  code = code.replace(/[^A-Za-z0-9_-]/g, '');
  if (!code) return null;
  try {
    const p = JSON.parse(b64urlDecode(code));
    if (!p || p.v !== 1) return null;
    if (p.k != null && typeof p.k !== 'string') return null;
    if (p.c != null && !Array.isArray(p.c)) return null;
    if (p.f != null && !Array.isArray(p.f)) return null;
    return p;
  } catch { return null; }
}
// 舊版設定碼裡的影城、收藏已經用不到，只匯入金鑰
function setupSummary(p) {
  return p.k ? ['・TMDB 金鑰（取代目前的）'] : [];
}
function confirmImport(p) {
  const lines = setupSummary(p);
  if (!lines.length) { alert('這個設定碼裡沒有任何設定'); return false; }
  if (!confirm('要匯入這些設定嗎？\n\n' + lines.join('\n'))) return false;
  setKey(p.k.trim());
  return true;
}

let qrLib;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve();
  return qrLib ||= new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/qrcode.js';
    sc.onload = ok;
    sc.onerror = () => { qrLib = null; fail(new Error('QR')); };
    document.head.appendChild(sc);
  });
}

async function renderShareBox() {
  const box = $('#sync-box');
  if (!box) return;
  const home = location.origin + location.pathname, empty = !getKey();
  const code = makeSetupCode();
  const link = empty ? home : setupLink(code);
  const copyHome = `<button class="btn secondary" data-action="copy" data-text="${esc(home)}">複製網址</button>`;
  if (empty && !TM.data) { box.innerHTML = '<div class="sync-panel"><p class="hint">還沒設定 TMDB 金鑰，沒有可以分享的設定。</p></div>'; return; }
  box.innerHTML = `<div class="sync-panel">
      ${empty ? `
      <div class="qr" id="qr"><div class="spinner" style="margin:60px auto"></div></div>
      <p class="hint" style="text-align:center">另一支手機用相機掃描就能打開，不用做任何設定</p>
      <div class="sync-btns">${copyHome}</div>` : `
      <div class="qr" id="qr"><div class="spinner" style="margin:60px auto"></div></div>
      <p class="hint" style="text-align:center">另一支手機用相機掃描，會用 Safari 開啟並匯入 TMDB 金鑰</p>
      <div class="sync-btns">
        <button class="btn secondary" data-action="copy" data-text="${esc(link)}">複製連結</button>
        <button class="btn secondary" data-action="copy" data-text="${esc(code)}">複製設定碼</button>
        ${navigator.share ? `<button class="btn" data-action="share-link" data-text="${esc(link)}">分享…</button>` : ''}
      </div>
      <p class="hint">
        <b>已經把 App 加到主畫面的手機：</b>主畫面 App 和 Safari 的資料是分開的，請複製「設定碼」，在那支手機的 App 裡打開設定 →「從其他手機匯入」貼上。<br>
        ${ico('alert')} 內含你的 TMDB 金鑰，只傳給自己或信任的人。
      </p>
      ${TM.data ? `<p class="hint"><b>要給朋友用：</b>傳網址就好，不用設定，也不用給金鑰。</p>
      <div class="sync-btns">${copyHome}</div>` : ''}`}
    </div>`;
  if (link.length <= QR_MAX) {
    try {
      await loadQrLib();
      const qr = window.qrcode(0, 'L');
      qr.addData(link);
      qr.make();
      const el = $('#qr');
      if (el) el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
    } catch {
      const el = $('#qr');
      if (el) el.innerHTML = '<p class="hint" style="color:#333">QR Code 載入失敗，請改用連結或設定碼。</p>';
    }
  }
}

function renderImportBox() {
  const box = $('#sync-box');
  if (!box) return;
  box.innerHTML = `<div class="sync-panel">
      <form class="form" id="import-form">
        <textarea class="input" id="import-text" rows="3" placeholder="貼上另一支手機的設定碼或連結" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <button class="btn block" type="submit">匯入</button>
      </form>
      <p class="hint">在原本的手機打開設定 →「分享設定到其他手機」→「複製設定碼」，傳到這支手機後貼上。</p>
    </div>`;
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('已複製'); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已複製'); } catch { prompt('請手動複製：', t); }
    ta.remove();
  }
}

// 用連結開啟時（#setup=...）自動詢問是否匯入
function handleSetupHash() {
  if (!location.hash.startsWith(SETUP_PREFIX)) return;
  const p = parseSetup(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (!p) { alert('設定連結無效或不完整'); return; }
  if (!confirmImport(p)) return;
  if (navigator.standalone === false) {
    alert('匯入完成！\n\n要加到主畫面：按 Safari 的「分享 →加入主畫面」。\n\n加入後如果 App 裡沒有這些設定，請在原手機複製「設定碼」，貼到 App 的設定 →「從其他手機匯入」。');
  } else toast('已匯入設定');
}

/* ===== 事件 ===== */
document.addEventListener('click', e => {
  const a = e.target.closest('[data-action]');
  if (!a) return;
  const act = a.dataset.action;
  // 記下剛點的選項，重畫後若在畫面外才帶進來
  if (a.classList.contains('chip')) { const k = Object.keys(a.dataset).find(x => x !== 'action'); lastChip = { act, k, v: k ? a.dataset[k] : undefined }; }
  else lastChip = null;
  if (act === 'go') goView(a.dataset.view);
  else if (act === 'pet') petPlay(a.closest('.pet'));
  else if (act === 'area-open') openArea();
  else if (act === 'area-close') backArea();
  else if (act === 'area-pick') pickArea(a.dataset.area);
  else if (act === 'pick-th') goView('theater', { th: a.dataset.th });
  else if (act === 'open-settings') openSettings();
  else if (act === 'close-settings') { if (navCur().settings) goBack(); else closeSettings(); }
  else if (act === 'close-detail') { if (navCur().detail) goBack(); else closeDetail(); }
  else if (act === 'detail') openDetail(+a.dataset.id);
  else if (act === 'share-film' || act === 'share-go') shareFilm();
  else if (act === 'share-th') shareToggle(a.dataset.th);
  else if (act === 'share-hall') shareToggle(a.dataset.th, a.dataset.hall);
  else if (act === 'share-date') sharePickDate(a.dataset.date);
  else if (act === 'share-close') backShare();
  else if (act === 'film-info') openFilmInfo(a.dataset.film, a.dataset.fallback === 'st');
  else if (act === 'open-st') openShowtimes(a.dataset.film, true, { date: a.dataset.date, th: a.dataset.th, ver: a.dataset.ver });
  else if (act === 'close-st') { if (navCur().st) goBack(); else closeShowtimes(); }
  else if (act === 'date') { ST.date = a.dataset.date; render(); }
  else if (act === 'st-date') { ST.date = a.dataset.date; renderStSheet(); }
  else if (act === 'st-ver') { ST.ver = a.dataset.ver; renderStSheet(); }
  else if (act === 'st-started') { ST.showStarted = !ST.showStarted; renderStSheet(); }
  else if (act === 'st-reload') { loadShowtimes(true); TM.at = 0; loadTmdb(); }
  else if (act === 'slot') { state.slot = a.dataset.slot; render(); }
  else if (act === 'hall') {
    const k = a.dataset.hall, hs = state.halls || [];
    state.halls = hs.includes(k) ? hs.filter(x => x !== k) : [...hs, k];
    render();
  }
  else if (act === 'brand') { const b = a.dataset.brand, bs = state.brands; state.brands = bs.includes(b) ? bs.filter(x => x !== b) : [...bs, b]; render(); }
  else if (act === 'hall-cat') { if (state.hallCat !== a.dataset.cat) state.halls = []; state.hallCat = a.dataset.cat; render(); }
  else if (act === 'min-rating') { state.minRating = +a.dataset.v; render(); }
  else if (act === 'soon-tab') { state.soonTab = a.dataset.v; render(); window.scrollTo(0, 0); }
  else if (act === 'soon-month') { state.soonMonth = a.dataset.v; render(); window.scrollTo(0, 0); }
  else if (act === 'rate-tab') { state.rateTab = a.dataset.v; render(); }
  else if (act === 'bo-scope') { state.boScope = a.dataset.v; render(); }
  else if (act === 'bo-info') openBoInfo(a.dataset.k);
  else if (act === 'cl-dec') { state.clDecade = a.dataset.v; render(); window.scrollTo(0, 0); }
  else if (act === 'cl-info') openClassic(a.dataset.id);
  else if (act === 'hot-by') { state.hotBy = a.dataset.v; render(); }
  else if (act === 'hot-all') { state.hotAll = true; render(); }
  else if (act === 'scroll-showtimes') {
    e.preventDefault();
    $('#showtimes').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (act === 'share-open') {
    renderShareBox();
  } else if (act === 'import-open') {
    renderImportBox();
    $('#import-text')?.focus();
  } else if (act === 'copy') {
    copyText(a.dataset.text);
  } else if (act === 'share-link') {
    navigator.share({ title: '電影查詢設定', text: '打開連結匯入電影查詢的設定', url: a.dataset.text }).catch(() => {});
  } else if (act === 'clear-rate') {
    RT.cache = {}; RT.errT = 0; if (TM.data) applyTmdb(); else save(LS.rate, {});
    TM.at = 0; loadTmdb(); toast('重新載入中…');
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'st-th') { ST.th = e.target.value; renderStSheet(); }
  else if (e.target.id === 'st-lang') { ST.lang = e.target.value; renderStSheet(); }
  else if (e.target.id === 't-from') { state.from = +e.target.value; if (state.to <= state.from) state.to = state.from + 1; render(); }
  else if (e.target.id === 't-to') { state.to = +e.target.value; if (state.to <= state.from) state.from = state.to - 1; render(); }
});

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'import-form') {
    const p = parseSetup($('#import-text').value);
    if (!p) { toast('設定碼無效，請確認有完整複製'); return; }
    if (confirmImport(p)) { toast('已匯入設定'); openSettings(false); }
    return;
  }
  if (e.target.id === 'key-form') saveKey($('#key-input').value);
});

document.addEventListener('input', e => {
  if (e.target.id === 'st-q') { ST.query = e.target.value; render(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !e.repeat) {
    if (areaOpen()) backArea();
    else if (!$('#settings').hidden) navCur().settings ? goBack() : closeSettings();
    else if (!$('#st-sheet').hidden) navCur().st ? goBack() : closeShowtimes();
    else if (!$('#detail').hidden) navCur().detail ? goBack() : closeDetail();
    else if (state.view !== 'home') goBack();
  }
});

// 支援 iOS 左滑返回 / 瀏覽器返回鍵
// 每一頁都是真的瀏覽器歷史紀錄（iOS 左滑返回時看到的上一頁快照才會正確）。
// 每筆紀錄帶 idx；返回之後如果被「前進」手勢帶回後面的頁，就立刻退回原本那頁，不切換畫面。
// （v1.22 改成只留兩筆紀錄的做法，會讓 iOS 返回手勢顯示空白快照而變黑畫面，已改掉）
const NAV = { idx: 0, max: 0, n: 0, cur: { view: 'home', idx: 0 }, bouncing: false };   // max：最後開過的那頁；大於 idx 就是「有頁可以前進」；n：換過幾次頁
const navCur = () => NAV.cur;
function navPush(st) {
  st = { ...st, idx: NAV.idx + 1 };
  NAV.idx = NAV.max = st.idx; NAV.cur = st; NAV.n++;
  history.pushState(st, '');
  edgeGuard();
}
function goBack() { NAV.n++; history.back(); }
// 連點兩下：第一下已經換頁了，第二下不算。不然關閉會一次退兩層，或點到新頁面上剛好在同一個位置的東西
const TAP = { t: -1e3, x: 0, y: 0, n: 0 };
addEventListener('click', e => {
  if (!e.detail) return;                     // 鍵盤、程式觸發的不管
  if (e.timeStamp - TAP.t < 350 && Math.hypot(e.clientX - TAP.x, e.clientY - TAP.y) < 30 && TAP.n !== NAV.n) { e.stopPropagation(); e.preventDefault(); return; }
  Object.assign(TAP, { t: e.timeStamp, x: e.clientX, y: e.clientY, n: NAV.n });
}, true);
// 按壓回饋：手指一碰到能點的東西就微縮、變暗，放開彈回；開始滑動就取消（不會捲動時整排閃）
const PRESS = { el: null, x: 0, y: 0, t: 0 };
const PRESSABLE = '[data-action], button, a[href], .chip, .tile, summary';
function pressOff(delay = 0) {
  const el = PRESS.el; PRESS.el = null;
  if (!el) return;
  const wait = Math.max(delay, 110 - (Date.now() - PRESS.t));   // 很快點一下也看得到
  setTimeout(() => el.classList.remove('pressed'), Math.max(0, wait));
}
function pressOn(target, x, y) {
  const el = target?.closest(PRESSABLE);
  if (!el || el.disabled || el.matches('input, select, textarea')) return;
  pressOff();
  PRESS.el = el; PRESS.x = x; PRESS.y = y; PRESS.t = Date.now();
  el.classList.add('pfx', 'pressed');
}
document.addEventListener('pointerdown', e => { if (!(e.button > 0)) pressOn(e.target, e.clientX, e.clientY); }, { passive: true });
document.addEventListener('pointermove', e => {
  if (PRESS.el && Math.hypot(e.clientX - PRESS.x, e.clientY - PRESS.y) > 8) { PRESS.el.classList.remove('pressed'); PRESS.el = null; }
}, { passive: true });
document.addEventListener('pointerup', () => pressOff(), { passive: true });
document.addEventListener('pointercancel', () => { if (PRESS.el) { PRESS.el.classList.remove('pressed'); PRESS.el = null; } }, { passive: true });
window.addEventListener('scroll', () => { if (PRESS.el) { PRESS.el.classList.remove('pressed'); PRESS.el = null; } }, { passive: true, capture: true });

// iPhone 從螢幕右緣往左滑會「前進」到剛離開的那頁：畫面滑過去又被下面的 popstate 彈回來，看起來像亂跳。
// 系統沒有開關可以關，但手指碰到螢幕的那一刻 preventDefault，這個手勢就不會開始。
// 所以只有「有頁可以前進」的時候，在右緣放一條看不見的窄條擋住；窄條上的點按、捲動由程式轉給底下的畫面。
// 左緣往右滑（返回）完全不碰。
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let guardEl = null;
function edgeGuard() {
  if (!IS_IOS) return;
  (guardEl ||= makeGuard()).hidden = !(NAV.max > NAV.idx || window.navigation?.canGoForward);
}
function makeGuard() {
  const g = document.createElement('div');
  g.id = 'edge-guard';
  document.body.append(g);
  let d = null, raf = 0;
  const POS = { x: 'scrollLeft', y: 'scrollTop' };
  const below = (x, y) => { g.style.pointerEvents = 'none'; const el = document.elementFromPoint(x, y); g.style.pointerEvents = ''; return el; };
  const scroller = (el, axis) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (axis === 'x' ? n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(cs.overflowX) : n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(cs.overflowY)) return n;
    }
    return axis === 'y' && !el?.closest('.sheet') && !document.body.classList.contains('at-home') ? document.scrollingElement : null;
  };
  // 放開後照 iOS 的減速方式繼續滑一段
  const glide = (box, axis, v) => {
    let last = performance.now(), pos = box[POS[axis]];
    const step = now => {
      const dt = Math.min(40, now - last); last = now;
      v *= .998 ** dt; pos -= v * dt;
      box[POS[axis]] = pos;
      raf = Math.abs(v) > .03 && Math.abs(box[POS[axis]] - pos) < 2 ? requestAnimationFrame(step) : 0;   // 到底了就停
    };
    raf = requestAnimationFrame(step);
  };
  document.addEventListener('touchstart', () => { cancelAnimationFrame(raf); }, { passive: true, capture: true });
  g.addEventListener('touchstart', e => {
    e.preventDefault();
    const gliding = raf; raf = 0;
    if (e.touches.length > 1) { d = null; return; }
    const { clientX: x, clientY: y } = e.touches[0], el = below(x, y);
    d = { x, y, el, t: Date.now(), tap: !gliding, axis: null, box: null, from: 0, start: 0, v: 0, p: 0, pt: 0 };
    if (d.tap) pressOn(el, x, y);
  }, { passive: false });
  g.addEventListener('touchmove', e => {
    e.preventDefault();
    if (!d) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!d.axis) {
      if (Math.hypot(x - d.x, y - d.y) < 8) return;
      d.axis = Math.abs(x - d.x) > Math.abs(y - d.y) ? 'x' : 'y';
      d.box = scroller(d.el, d.axis);
      d.start = d.p = d.axis === 'x' ? x : y; d.pt = e.timeStamp; d.from = d.box?.[POS[d.axis]] || 0;
      return;
    }
    if (!d.box) return;
    const p = d.axis === 'x' ? x : y;
    if (e.timeStamp > d.pt) d.v = .4 * d.v + .6 * (p - d.p) / (e.timeStamp - d.pt);
    d.p = p; d.pt = e.timeStamp;
    d.box[POS[d.axis]] = d.from - (p - d.start);
  }, { passive: false });
  g.addEventListener('touchend', e => {
    const s = d; d = null;
    if (!s) return;
    pressOff();
    if (s.axis) { if (s.box && e.timeStamp - s.pt < 80 && Math.abs(s.v) > .1) glide(s.box, s.axis, s.v); return; }
    if (!s.tap || !s.el || Date.now() - s.t > 700) return;
    if (s.el.matches('input, select, textarea')) s.el.focus();
    s.el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: s.x, clientY: s.y }));
  });
  g.addEventListener('touchcancel', () => { d = null; pressOff(); });
  return g;
}
window.addEventListener('popstate', ev => {
  const st = ev.state || { view: 'home', idx: 0 };
  const idx = st.idx || 0;
  if (NAV.bouncing) { if (idx === NAV.idx) NAV.bouncing = false; return; }
  if (idx > NAV.idx) {                       // 前進手勢：不理它，退回原本那頁
    NAV.bouncing = true;
    NAV.max = Math.max(NAV.max, idx); edgeGuard();
    history.go(NAV.idx - idx);
    return;
  }
  NAV.idx = idx; NAV.cur = st; NAV.n++;
  edgeGuard();
  applyNav(st);
});
function applyNav(st) {
  if (!st.area) closeArea();
  if (!st.share) closeShare();
  if (!st.settings) closeSettings();
  if (!st.st && !$('#st-sheet').hidden) closeShowtimes();
  if (st.detail) { if (state.detailId !== st.detail || $('#detail').hidden) openDetail(st.detail, false); }
  else if (!$('#detail').hidden) closeDetail();
  // 時刻表 → 介紹 → 另一部片的時刻表，返回時要換回原本那部片
  if (st.st && ($('#st-sheet').hidden || ST.filmId !== st.st)) openShowtimes(st.st, false);
  if (st.settings && $('#settings').hidden) openSettings(false);
  // 兩個頁面同時開著時，照原本的順序疊（後開的在上面）
  const topEl = { st: '#st-sheet', detail: '#detail', settings: '#settings' }[st.top];
  if (topEl && !$(topEl).hidden) $(topEl).style.zIndex = ++sheetZ;
  const v = st.view || 'home';
  if (v !== state.view || (st.th || null) !== state.th) {
    state.view = v; state.th = st.th || null;
    window.scrollTo(0, 0);
    render();
    if (v === 'home') checkNewVersion();
  }
}

// 每分鐘更新「已開演」「幾分鐘後」
setInterval(() => {
  if (ST.error) loadShowtimes();          // 上次沒抓到：自己再試
  loadExtraRatings(); loadTmdb();
  if (!$('#st-sheet').hidden) { if (!['st-th', 'st-lang'].includes(document.activeElement?.id)) renderStSheet(); }   // 正在選影城、語言時不要重畫，選單會被關掉
  else if (state.view === 'film') { if (document.activeElement?.id !== 'st-q') renderWhenIdle(); }
  else if (!['t-from', 't-to'].includes(document.activeElement?.id)) render();
}, 60000);

// 詳細頁往下捲時，頂部列改為不透明
$('#detail').addEventListener('scroll', e => {
  const bar = $('.sheet-bar', e.target);
  if (bar) bar.classList.toggle('solid', e.target.scrollTop > 140);
}, { passive: true });

$('#btn-settings').addEventListener('click', () => openSettings());
$('#btn-back').addEventListener('click', goBack);
showCity();
handleSetupHash();
history.replaceState({ view: 'home', idx: 0 }, '');
edgeGuard();
render();
loadShowtimes();
loadExtraRatings();
loadPrices();
TM.first = loadTmdb().catch(() => {});
setTimeout(() => { for (const k in AREAS) { new Image().src = `assets/3d/area-${k}.webp`; cityLayer(k); } }, 2500);   // 先抓好區域圖示和街景，第一次打開選單、換區域就看得到
addEventListener('online', () => { if (ST.error) loadShowtimes(); });
// 從背景回到前景時，資料超過 30 分鐘就重新抓
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - ST.fetchedAt > 30 * 60 * 1000) loadShowtimes(true);
  if (!document.hidden) checkNewVersion();
});

// 自動檢查新版本：GitHub Pages 會快取約 10 分鐘，version.json 加時間參數繞過快取。
// 有新版就用帶新版本號的網址重新開啟（index.html 也換網址，才不會又讀到舊的），每個版本只重載一次。
const verNum = v => String(v).split('.').map(n => +n || 0);
const newerThan = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function checkNewVersion() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (!version || !newerThan(version, APP_VERSION)) return;
    if (sessionStorage.getItem('movie.reloadedFor') === version) return;   // 這個版本已經重載過一次
    // 正在看某一頁時不打斷，回首頁或下次打開再更新
    if (state.view !== 'home' || !$('#st-sheet').hidden || !$('#detail').hidden || !$('#settings').hidden || !$('#area-sheet').hidden || !$('#share-sheet').hidden) return;
    sessionStorage.setItem('movie.reloadedFor', version);
    location.replace(location.pathname + '?v=' + encodeURIComponent(version));
  } catch {}
}
checkNewVersion();
