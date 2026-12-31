// 補充評分：IMDb（OMDb API）＋ PTT movie 版好評度，輸出 data/ratings.json
// 由 GitHub Actions 每 6 小時跑一次（PTT 一天搜兩次）（.github/workflows/ratings.yml），也可在本機執行：
//   OMDB_KEY=xxxx node scripts/ratings.mjs
// - 片名、英文片名、IMDb 編號、上映日期：開眼電影網的電影頁（存起來，不用每天重抓）
// - IMDb 評分、爛番茄新鮮度、Metacritic：OMDb（需要 OMDB_KEY，免費金鑰；沒設定就跳過）。先用 IMDb 編號查，查不到改用英文片名＋年份
// - PTT：movie 版搜尋片名主標題，只算標題有雷標籤的原文（不算 Re:），只算上映前 45 天之後的文章（避免算到前作）
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const SHOWTIMES = ['taichung', 'taipei', 'tainan'].map(a => new URL(`../data/${a}.json`, import.meta.url));
const OUT = new URL('../data/ratings.json', import.meta.url);
const UA = 'Mozilla/5.0 (personal movie rating viewer; once a day)';
const OMDB_KEY = process.env.OMDB_KEY || '';
const KEEP_GONE = 180 * 86400e3;   // 下檔後評分保留多久
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, { tries = 3, delay = 700, headers = {} } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW', ...headers }, signal: AbortSignal.timeout(20000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const body = await res.text();
      await sleep(delay);
      return body;
    } catch (e) {
      lastErr = e;
      await sleep(1500 * (i + 1));
    }
  }
  throw lastErr;
}

const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').trim();

/* ---------- 開眼電影頁：英文片名、IMDb 編號、上映日期 ---------- */
async function atmoviesInfo(fid, title) {
  if (!/^f/.test(fid)) return {};                       // 秀泰官網才有的片沒有開眼頁
  const html = await get(`https://www.atmovies.com.tw/movie/${fid}/`);
  if (!html) return {};
  const t = html.match(/<title>([^<]*)<\/title>/)?.[1] || '';
  const full = decode(t.replace(/\s*@movies.*$/, ''));
  // <title> 是「中文片名 英文片名」，去掉中文部分就是英文片名
  let en = full.startsWith(title) ? full.slice(title.length).trim() : (full.match(/[A-Za-z0-9][^㐀-鿿]*$/)?.[0] || '').trim();
  en = en.replace(/^.*[\u3400-\u9fff][^A-Za-z\d]*/, '');      // 開眼的中文片名比較長：「憤怒鳥玩電影3」後面還有「：全家總動員」
  if (!/[A-Za-z]/.test(en)) en = '';
  const imdb = html.match(/imdb\.com\/title\/(tt\d+)/)?.[1] || '';
  const rel = html.match(/上映日期：(?:<[^>]+>)?\s*(\d{4})\/(\d{2})\/(\d{2})/);
  return { en, imdb, release: rel ? `${rel[1]}-${rel[2]}-${rel[3]}` : '' };
}

/* ---------- OMDb ---------- */
let omdbOff = null;      // 金鑰錯誤或一天的額度用完（HTTP 401）：這次剩下的都不用再問
async function omdb(params) {
  if (omdbOff) throw omdbOff;
  const u = new URL('https://www.omdbapi.com/');
  for (const [k, v] of Object.entries({ apikey: OMDB_KEY, ...params })) if (v) u.searchParams.set(k, v);
  let body;
  try { body = await get(u, { delay: 300 }); }
  catch (e) {
    const err = new Error(e.message.replace(/\s*https?:\S+/, ''));     // 網址裡有金鑰，不要寫進紀錄
    if (/HTTP 401/.test(err.message)) omdbOff = err;
    throw err;
  }
  const j = body ? JSON.parse(body) : null;
  return j && j.Response === 'True' ? j : null;
}
// IMDb 官方每日資料集（title.ratings.tsv.gz，個人非商業用途免費）：分數、人數最新、最齊，
// OMDb 對新片常常還是 N/A，所以分數以這份為準，OMDb 只用來找編號和爛番茄
async function loadImdbDataset() {
  const res = await fetch('https://datasets.imdbws.com/title.ratings.tsv.gz', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`IMDb 資料集 HTTP ${res.status}`);
  const text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8');
  const map = new Map();
  for (const line of text.split('\n')) {
    const [id, v, n] = line.split('\t');
    if (id?.startsWith('tt')) map.set(id, [parseFloat(v), parseInt(n, 10)]);
  }
  return map;
}
let IMDB_DS = null;
function withDataset(r, info) {
  const id = r?.id || info.imdb;
  const ds = id && IMDB_DS?.get(id);
  if (!ds) return r;
  return { ...(r || {}), id, v: ds[0], n: ds[1] };
}
async function imdbRating(info) {
  if (!OMDB_KEY) return null;
  const year = info.release?.slice(0, 4);
  let j = info.imdb ? await omdb({ i: info.imdb }) : null;
  // 開眼的 IMDb 連結偶爾是錯的：片名對不上、年份又差很多才不採用
  // （重映片的上映日期是這次重映的日期，年份本來就會差很多，片名對得上就照用，不然會被換成同名的新作品）
  const enKey = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const a = enKey(j?.Title), b = enKey(info.en);
  const sameTitle = a && b && (a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a))));
  if (j && info.en && year && Math.abs(+j.Year?.slice(0, 4) - +year) > 2 && !sameTitle) j = null;
  if (!j && info.en) j = await omdb({ t: info.en, y: year, type: 'movie' }) || await omdb({ t: info.en, type: 'movie' });
  if (!j) return null;
  const v = parseFloat(j.imdbRating);
  const n = parseInt(String(j.imdbVotes || '').replace(/,/g, ''), 10);
  // 爛番茄：OMDb 回應的 Ratings 裡附有影評新鮮度（Tomatometer），沒有觀眾分數
  const rt = parseInt((j.Ratings || []).find(r => r.Source === 'Rotten Tomatoes')?.Value, 10);
  // Metacritic：專業影評加權平均（0–100），OMDb 的 Metascore
  const mc = parseInt(j.Metascore, 10);
  const out = { id: j.imdbID, ...(rt >= 0 ? { rt } : {}), ...(mc >= 0 ? { mc } : {}) };
  if (v > 0) Object.assign(out, { v, n: n || 0 });
  return out;
}

/* ---------- PTT movie 版 ---------- */
// 雷標籤分類：好雷、普好雷、超好雷…正面；普雷中性；普負雷、負雷、爛雷…負面；有雷、無雷、微雷不是評價，不算
function classify(tag) {
  const t = tag.replace(/\s/g, '');
  if (!/雷/.test(t)) return null;
  if (/負|爛|糞|雷爆|地雷|屎/.test(t)) return 'neg';
  if (/好|神|讚|推/.test(t)) return 'pos';
  if (/普/.test(t)) return 'neu';
  return null;
}
// 搜尋關鍵字：冒號前的主標題，去掉「劇場版」、版本字樣；主標有空格時另外用第一段、最長的那一段再搜
const NOISE_RE = /劇場版|電影版|數位修復版?|4K.*$|重映版?|特別場|現場直播.*$|IMAX|3D/gi;
const EVENT_RE = /連映|影展|特映|馬拉松|影集/;
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
// 續集編號：「沙丘：第二部」→ 2
function seqNo(title) {
  const m = title.match(/第\s*([一二三四五六七八九十]|\d+)\s*[部集章]/) || title.match(/[^\d.\-]\s*(\d)\s*$/);
  return m ? (CN_NUM[m[1]] || +m[1]) : 0;
}
function keywords(title) {
  const [head, ...rest] = title.split(/[：:]/);
  const sub = rest.join('：').replace(NOISE_RE, '').trim();
  const k = head.replace(NOISE_RE, '').replace(/[《》「」]/g, '').trim();
  const out = new Set();
  if (k.length >= 2) out.add(k);
  // 連映場、影展這類活動場只用完整名稱搜，不拆成「哥吉拉」去吃到別部的心得
  if (!EVENT_RE.test(title)) {
    // 英文短字（Jim、Queen）太常見，不單獨搜
    const parts = k.split(/\s+/).filter(p => p.length >= 2 && !(/^[\x00-\x7f]+$/.test(p) && p.length < 5));
    if (parts.length > 1) { out.add(parts[0]); out.add([...parts].sort((a, b) => b.length - a.length)[0]); }
    // 主標題是英文時，中文副標也拿來搜（Jim Queen：肌情四射）
    if (/^[\x00-\x7f\s]+$/.test(k) && sub.length >= 2 && !/^[\x00-\x7f\s]+$/.test(sub)) out.add(sub);
  }
  return [...out].slice(0, 3);
}
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 這篇文章算不算這部片：
// - 只有兩個字的片名（希望、日光）要緊接在標籤後面才算，避免一般用語誤判
// - 同一系列有多部在上映（沙丘／沙丘：第二部），用續集編號分開
function matches(postTitle, kw, film) {
  const body = postTitle.replace(/^\s*\[[^\]]*\]\s*/, '');
  if (!body.includes(kw)) return false;
  if (kw.length <= 2 && !new RegExp('^[《「\\s]*' + escRe(kw) + '(?![\\u4e00-\\u9fff])').test(body)) return false;
  if (film.siblings) {
    const after = body.slice(body.indexOf(kw) + kw.length);
    const m = after.match(/^\s*[：:]?\s*(?:第\s*([一二三四五六七八九十]|\d+)\s*[部集章]|(\d)(?![\d.]))/);
    const n = m ? (CN_NUM[m[1]] || +(m[1] || m[2])) : 0;
    if (n !== film.seq && !(n === 0 && film.seq === 1)) return false;
  }
  return true;
}
async function pttSearch(kw, sinceTs, film) {
  const posts = new Map();
  for (let page = 1; page <= 8; page++) {
    const html = await get(`https://www.ptt.cc/bbs/movie/search?page=${page}&q=${encodeURIComponent(kw)}`, { delay: 900, headers: { cookie: 'over18=1' } });
    if (!html) break;
    const items = [...html.matchAll(/<div class="title">\s*<a href="(\/bbs\/movie\/M\.(\d+)\.A\.[^"]+)">([^<]*)<\/a>/g)];
    if (!items.length) break;
    let older = 0;
    for (const [, href, ts, rawTitle] of items) {
      const t = decode(rawTitle);
      if (+ts < sinceTs) { older++; continue; }
      if (/^\s*(Re|Fw)\s*:/i.test(t)) continue;           // 只算原文心得
      if (!matches(t, kw, film)) continue;
      const tag = t.match(/^\s*\[([^\]]{1,8})\]/)?.[1];
      const c = tag && classify(tag);
      if (c) posts.set(href, { c, tag, title: t });
    }
    if (older === items.length) break;                    // 這頁全是更早的文章，不用再往下翻
  }
  return posts;
}
async function pttScore(title, startDate, film) {
  const sinceTs = Math.floor((new Date(startDate + 'T00:00:00+08:00').getTime() - 45 * 86400e3) / 1000);
  const all = new Map();
  const kws = keywords(title);
  for (const kw of kws) for (const [k, v] of await pttSearch(kw, sinceTs, film)) all.set(k, v);
  const cnt = { pos: 0, neu: 0, neg: 0 };
  for (const p of all.values()) cnt[p.c]++;
  const n = cnt.pos + cnt.neu + cnt.neg;
  return { ...cnt, n, pct: n ? Math.round(cnt.pos / n * 100) : null, q: kws };
}

/* ---------- 主程式 ---------- */
async function main() {
  // 三個區域在演的片合在一起，同一部片只查一次
  const st = { films: [] };
  const got = new Set(), all = [], dup = new Map();
  for (const u of SHOWTIMES) {
    let d; try { d = JSON.parse(await readFile(u, 'utf8')); } catch (e) { console.warn(`讀不到 ${u.pathname}`); continue; }
    for (const f of d.films) if (!got.has(f.id)) { got.add(f.id); all.push(f); }
  }
  // 同一部片有的區域是開眼編號（f…）、有的只有官網編號（o…、st…）：只查開眼那筆，另一筆直接共用結果
  const atm = new Map(all.filter(f => /^f/.test(f.id)).map(f => [f.title, f.id]));
  for (const f of all) { if (!/^f/.test(f.id) && atm.has(f.title)) dup.set(f.id, atm.get(f.title)); else st.films.push(f); }
  if (!st.films.length) throw new Error('沒有任何區域的場次資料');
  let prev = {};
  try { prev = JSON.parse(await readFile(OUT, 'utf8')).films || {}; } catch {}
  const films = {};
  const fails = [];
  let pttOk = 0, pttFail = 0;
  try { IMDB_DS = await loadImdbDataset(); console.log(`IMDb 資料集：${IMDB_DS.size} 筆`); }
  catch (e) { fails.push(`IMDb 資料集: ${e.message}`); }
  // 同一個搜尋關鍵字有多部片在上映（沙丘、沙丘：第二部、沙丘：第三部）→ 用續集編號分開
  const byKw = {};
  for (const f of st.films) (byKw[keywords(f.title)[0]] ||= []).push(f);
  const meta = {};
  for (const fs of Object.values(byKw)) for (const f of fs) meta[f.id] = { seq: seqNo(f.title), siblings: fs.length > 1 };
  for (const f of st.films) {
    const old = prev[f.id] || {};
    const out = { title: f.title };
    try {
      // 開眼資料存起來沿用（每 7 天更新一次）
      const fresh = old.info && Date.now() - (old.infoAt || 0) < 7 * 86400e3;
      out.info = fresh ? old.info : await atmoviesInfo(f.id, f.title);
      out.infoAt = fresh ? old.infoAt : Date.now();
    } catch (e) { out.info = old.info || {}; out.infoAt = old.infoAt || 0; fails.push(`開眼 ${f.title}: ${e.message}`); }
    try {
      // OMDb 免費額度一天 1,000 次：上映一個月內、分數還沒齊的片每次都查，其他的一天查一次（IMDb 分數每次都用資料集更新，不受影響）
      const full = old.imdb?.id && old.imdb.rt != null && old.imdb.mc != null;
      const isNew = Date.now() - Date.parse(out.info.release || f.since || 0) < 30 * 86400e3;
      if (old.imdbAt && old.title === f.title && (full || !isNew) && Date.now() - old.imdbAt < 22 * 3600e3) { out.imdb = withDataset(old.imdb, out.info) ?? null; out.imdbAt = old.imdbAt; }
      else {
        const r = await imdbRating(out.info);     // OMDb 偶爾漏給爛番茄、Metacritic：查到過的先留著
        out.imdb = withDataset(r && r.id === old.imdb?.id ? { ...old.imdb, ...r } : r, out.info) ?? old.imdb ?? null;
        if (OMDB_KEY) out.imdbAt = Date.now();
      }
    }
    catch (e) { out.imdb = withDataset(old.imdb, out.info) ?? null; if (old.imdbAt) out.imdbAt = old.imdbAt; fails.push(`OMDb ${f.title}: ${e.message}`); }
    try {
      const start = out.info.release || f.since || new Date().toISOString().slice(0, 10);
      // 排程每 6 小時跑一次，PTT 每 12 小時才重搜（一天兩次，不要太常打擾 PTT）
      if (old.ptt && old.title === f.title && Date.now() - (old.pttAt || 0) < 10 * 3600e3) { out.ptt = old.ptt; out.pttAt = old.pttAt; }
      else { out.ptt = await pttScore(f.title, start, meta[f.id]); out.pttAt = Date.now(); }
      pttOk++;
    } catch (e) { out.ptt = old.ptt ?? null; pttFail++; fails.push(`PTT ${f.title}: ${e.message}`); }
    out.seen = Date.now();
    films[f.id] = out;
    console.log(`${f.title}｜IMDb ${out.imdb?.v ?? '-'}｜爛番茄 ${out.imdb?.rt ?? '-'}｜Metacritic ${out.imdb?.mc ?? '-'}｜PTT ${out.ptt ? `${out.ptt.pct ?? '-'}% (${out.ptt.n} 篇：好 ${out.ptt.pos}／普 ${out.ptt.neu}／負 ${out.ptt.neg}) [${out.ptt.q.join('、')}]` : '失敗'}`);
  }
  // 三個區域都下檔的片：評分保留半年（介紹頁還看得到），IMDb 分數用資料集免費更新，不再查 OMDb、PTT
  for (const [id, src] of dup) films[id] = { ...films[src] };
  let kept = 0;
  for (const [fid, old] of Object.entries(prev)) {
    if (films[fid]) continue;
    const seen = old.seen || Date.now();
    if (Date.now() - seen > KEEP_GONE) continue;
    films[fid] = { ...old, imdb: old.imdb?.id ? withDataset(old.imdb, old.info || {}) : old.imdb ?? null, seen, gone: true };
    kept++;
  }
  if (kept) console.log(`已下檔、保留評分：${kept} 部`);
  if (!OMDB_KEY) console.log('沒有設定 OMDB_KEY，略過 IMDb 評分');
  if (fails.length) console.log('失敗：\n' + fails.join('\n'));
  if (pttOk === 0 && pttFail > 0) throw new Error('PTT 全部抓取失敗');
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), films }));
  console.log(`完成：${st.films.length} 部上映中＋${kept} 部已下檔`);
}
main().catch(e => { console.error(e); process.exit(1); });
