// 補充評分：IMDb（OMDb API）＋ PTT movie 版好評度，輸出 data/ratings.json
// 由 GitHub Actions 每天跑一次（.github/workflows/ratings.yml），也可在本機執行：
//   OMDB_KEY=xxxx node scripts/ratings.mjs
// - 片名、英文片名、IMDb 編號、上映日期：開眼電影網的電影頁（存起來，不用每天重抓）
// - IMDb 評分：OMDb（需要 OMDB_KEY，免費金鑰；沒設定就跳過）。先用 IMDb 編號查，查不到改用英文片名＋年份
// - PTT：movie 版搜尋片名主標題，只算標題有雷標籤的原文（不算 Re:），只算上映前 45 天之後的文章（避免算到前作）
import { readFile, writeFile } from 'node:fs/promises';

const SHOWTIMES = new URL('../data/taichung.json', import.meta.url);
const OUT = new URL('../data/ratings.json', import.meta.url);
const UA = 'Mozilla/5.0 (personal movie rating viewer; once a day)';
const OMDB_KEY = process.env.OMDB_KEY || '';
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
  if (!/[A-Za-z]/.test(en)) en = '';
  const imdb = html.match(/imdb\.com\/title\/(tt\d+)/)?.[1] || '';
  const rel = html.match(/上映日期：(?:<[^>]+>)?\s*(\d{4})\/(\d{2})\/(\d{2})/);
  return { en, imdb, release: rel ? `${rel[1]}-${rel[2]}-${rel[3]}` : '' };
}

/* ---------- OMDb ---------- */
async function omdb(params) {
  const u = new URL('https://www.omdbapi.com/');
  for (const [k, v] of Object.entries({ apikey: OMDB_KEY, ...params })) if (v) u.searchParams.set(k, v);
  const body = await get(u, { delay: 300 });
  const j = body ? JSON.parse(body) : null;
  return j && j.Response === 'True' ? j : null;
}
async function imdbRating(info) {
  if (!OMDB_KEY) return null;
  const year = info.release?.slice(0, 4);
  let j = info.imdb ? await omdb({ i: info.imdb }) : null;
  // 開眼的 IMDb 連結偶爾是錯的：片名、年份差太多就不採用
  if (j && info.en && year && Math.abs(+j.Year?.slice(0, 4) - +year) > 2) j = null;
  if (!j && info.en) j = await omdb({ t: info.en, y: year, type: 'movie' }) || await omdb({ t: info.en, type: 'movie' });
  if (!j) return null;
  const v = parseFloat(j.imdbRating);
  const n = parseInt(String(j.imdbVotes || '').replace(/,/g, ''), 10);
  if (!(v > 0)) return { id: j.imdbID };
  return { id: j.imdbID, v, n: n || 0 };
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
function keywords(title) {
  let k = title.split(/[：:]/)[0];
  k = k.replace(/劇場版|電影版|數位修復版?|4K.*$|重映版?|特別場|現場直播.*$|IMAX|3D/gi, '').replace(/[《》「」]/g, '').trim();
  const out = new Set();
  if (k.length >= 2) out.add(k);
  const parts = k.split(/\s+/).filter(p => p.length >= 2);
  if (parts.length > 1) { out.add(parts[0]); out.add([...parts].sort((a, b) => b.length - a.length)[0]); }
  return [...out].slice(0, 3);
}
async function pttSearch(kw, sinceTs) {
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
      const tag = t.match(/^\s*\[([^\]]{1,8})\]/)?.[1];
      const c = tag && classify(tag);
      if (c) posts.set(href, { c, tag, title: t });
    }
    if (older === items.length) break;                    // 這頁全是更早的文章，不用再往下翻
  }
  return posts;
}
async function pttScore(title, startDate) {
  const sinceTs = Math.floor((new Date(startDate + 'T00:00:00+08:00').getTime() - 45 * 86400e3) / 1000);
  const all = new Map();
  const kws = keywords(title);
  for (const kw of kws) for (const [k, v] of await pttSearch(kw, sinceTs)) all.set(k, v);
  const cnt = { pos: 0, neu: 0, neg: 0 };
  for (const p of all.values()) cnt[p.c]++;
  const n = cnt.pos + cnt.neu + cnt.neg;
  return { ...cnt, n, pct: n ? Math.round(cnt.pos / n * 100) : null, q: kws };
}

/* ---------- 主程式 ---------- */
async function main() {
  const st = JSON.parse(await readFile(SHOWTIMES, 'utf8'));
  let prev = {};
  try { prev = JSON.parse(await readFile(OUT, 'utf8')).films || {}; } catch {}
  const films = {};
  const fails = [];
  let pttOk = 0, pttFail = 0;
  for (const f of st.films) {
    const old = prev[f.id] || {};
    const out = { title: f.title };
    try {
      // 開眼資料存起來沿用（每 7 天更新一次）
      const fresh = old.info && Date.now() - (old.infoAt || 0) < 7 * 86400e3;
      out.info = fresh ? old.info : await atmoviesInfo(f.id, f.title);
      out.infoAt = fresh ? old.infoAt : Date.now();
    } catch (e) { out.info = old.info || {}; out.infoAt = old.infoAt || 0; fails.push(`開眼 ${f.title}: ${e.message}`); }
    try { out.imdb = await imdbRating(out.info) ?? old.imdb ?? null; }
    catch (e) { out.imdb = old.imdb ?? null; fails.push(`OMDb ${f.title}: ${e.message}`); }
    try {
      const start = out.info.release || f.since || new Date().toISOString().slice(0, 10);
      out.ptt = await pttScore(f.title, start);
      pttOk++;
    } catch (e) { out.ptt = old.ptt ?? null; pttFail++; fails.push(`PTT ${f.title}: ${e.message}`); }
    films[f.id] = out;
    console.log(`${f.title}｜IMDb ${out.imdb?.v ?? '-'}｜PTT ${out.ptt ? `${out.ptt.pct ?? '-'}% (${out.ptt.n} 篇：好 ${out.ptt.pos}／普 ${out.ptt.neu}／負 ${out.ptt.neg}) [${out.ptt.q.join('、')}]` : '失敗'}`);
  }
  if (!OMDB_KEY) console.log('沒有設定 OMDB_KEY，略過 IMDb 評分');
  if (fails.length) console.log('失敗：\n' + fails.join('\n'));
  if (pttOk === 0 && pttFail > 0) throw new Error('PTT 全部抓取失敗');
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), films }));
  console.log(`完成：${Object.keys(films).length} 部`);
}
main().catch(e => { console.error(e); process.exit(1); });
