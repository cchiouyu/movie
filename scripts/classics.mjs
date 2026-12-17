// 歷史經典榜：IMDb 官方資料集（個人非商業用途免費）算出前 250 名電影，輸出 data/classics.json
// 由 GitHub Actions 約兩週跑一次（每月 1、15 號）（.github/workflows/classics.yml），也可在本機執行：
//   OMDB_KEY=xxxx node scripts/classics.mjs
// - title.ratings.tsv.gz：分數、評分人數；title.basics.tsv.gz：片名、年份、類型、片長（約 200 MB，用串流讀，不整個載入）
// - 排名用加權分數（跟 IMDb Top 250 同樣的做法）：人數少的片往平均拉，避免少數人灌高分
// - OMDb（有 OMDB_KEY 才查）：爛番茄、Metacritic、國家、海報；存起來 60 天才重查，一次最多查 250 部（免費額度一天 1000 次）
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync, createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';

const OUT = new URL('../data/classics.json', import.meta.url);
const UA = 'Mozilla/5.0 (personal movie rating viewer; once a week)';
const OMDB_KEY = process.env.OMDB_KEY || '';
const TOP = 250;
const MIN_VOTES = 25000;      // 評分人數門檻
const OMDB_MAX = 250;         // 每次最多查幾部
const OMDB_TTL = 60 * 86400e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const GENRE = { Drama: '劇情', Crime: '犯罪', Action: '動作', Adventure: '冒險', Animation: '動畫', Biography: '傳記', Comedy: '喜劇', Documentary: '紀錄', Family: '家庭', Fantasy: '奇幻', History: '歷史', Horror: '恐怖', Music: '音樂', Musical: '歌舞', Mystery: '懸疑', Romance: '愛情', 'Sci-Fi': '科幻', Sport: '運動', Thriller: '驚悚', War: '戰爭', Western: '西部', 'Film-Noir': '黑色電影' };
const COUNTRY = { 'United States': '美國', 'United Kingdom': '英國', Japan: '日本', 'South Korea': '韓國', Korea: '韓國', France: '法國', Italy: '義大利', Germany: '德國', 'West Germany': '西德', India: '印度', Taiwan: '台灣', 'Hong Kong': '香港', China: '中國', Spain: '西班牙', Canada: '加拿大', Australia: '澳洲', 'New Zealand': '紐西蘭', Brazil: '巴西', Mexico: '墨西哥', Argentina: '阿根廷', Sweden: '瑞典', Denmark: '丹麥', Norway: '挪威', Iran: '伊朗', Turkey: '土耳其', Russia: '俄羅斯', 'Soviet Union': '蘇聯', Ireland: '愛爾蘭', Poland: '波蘭', Lebanon: '黎巴嫩', Israel: '以色列', Belgium: '比利時', Austria: '奧地利', Switzerland: '瑞士', Netherlands: '荷蘭', Thailand: '泰國' };

async function gz(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res;
}

async function omdb(id) {
  const u = new URL('https://www.omdbapi.com/');
  u.searchParams.set('apikey', OMDB_KEY); u.searchParams.set('i', id);
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
      if (res.status === 401) throw Object.assign(new Error('OMDb 額度用完或金鑰錯誤'), { stop: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      await sleep(250);
      return j.Response === 'True' ? j : null;
    } catch (e) { if (e.stop) throw e; await sleep(1500 * (i + 1)); }
  }
  return null;
}

async function main() {
  let prev = {};
  try { for (const f of JSON.parse(await readFile(OUT, 'utf8')).films) prev[f.id] = f; } catch {}

  // 1. 分數：留下人數夠多的
  const rRes = await gz('https://datasets.imdbws.com/title.ratings.tsv.gz');
  const rText = gunzipSync(Buffer.from(await rRes.arrayBuffer())).toString('utf8');
  const cand = new Map();
  for (const line of rText.split('\n')) {
    const [id, v, n] = line.split('\t');
    const votes = parseInt(n, 10);
    if (id?.startsWith('tt') && votes >= MIN_VOTES) cand.set(id, { v: parseFloat(v), n: votes });
  }
  console.log(`人數 ≥ ${MIN_VOTES}：${cand.size} 部（含影集等）`);

  // 2. 片名、類型：串流讀，只留候選裡的「電影」
  const bRes = await gz('https://datasets.imdbws.com/title.basics.tsv.gz');
  const rl = createInterface({ input: Readable.fromWeb(bRes.body).pipe(createGunzip()), crlfDelay: Infinity });
  const movies = [];
  for await (const line of rl) {
    const tab = line.indexOf('\t');
    const c = cand.get(line.slice(0, tab));
    if (!c) continue;
    const [id, type, primary, original, adult, year, , runtime, genres] = line.split('\t');
    if (type !== 'movie' || adult === '1') continue;
    movies.push({ id, en: primary, ...(original !== primary ? { orig: original } : {}), y: +year || 0, min: +runtime || 0, g: genres === '\\N' ? [] : genres.split(',').map(g => GENRE[g] || g), ...c });
  }
  console.log(`電影：${movies.length} 部`);
  if (movies.length < TOP) throw new Error('資料太少，可能下載不完整');

  // 3. 加權分數排名（貝氏平均：WR = (n·R + m·C) / (n + m)）
  const C = movies.reduce((s, f) => s + f.v, 0) / movies.length;
  for (const f of movies) f.w = (f.n * f.v + MIN_VOTES * C) / (f.n + MIN_VOTES);
  movies.sort((a, b) => b.w - a.w || b.n - a.n);
  const top = movies.slice(0, TOP).map(({ w, ...f }) => f);

  // 4. OMDb 補爛番茄、Metacritic、國家、海報（存起來沿用）
  let asked = 0, stop = !OMDB_KEY;
  for (const f of top) {
    const old = prev[f.id];
    const keep = old?.omdbAt && Date.now() - old.omdbAt < OMDB_TTL;
    if (old) for (const k of ['tom', 'mc', 'c', 'poster', 'omdbAt']) if (old[k] != null) f[k] = old[k];
    if (keep || stop || asked >= OMDB_MAX) continue;
    asked++;
    try {
      const j = await omdb(f.id);
      if (!j) continue;
      const tom = parseInt((j.Ratings || []).find(r => r.Source === 'Rotten Tomatoes')?.Value, 10);
      const mc = parseInt(j.Metascore, 10);
      if (tom >= 0) f.tom = tom;
      if (mc >= 0) f.mc = mc;
      const cs = String(j.Country || '').split(',').map(s => s.trim()).filter(Boolean);
      if (cs.length) f.c = cs.slice(0, 2).map(s => COUNTRY[s] || s);
      if (/^https?:/.test(j.Poster || '')) f.poster = j.Poster;
      f.omdbAt = Date.now();
    } catch (e) { console.log(e.message); stop = true; }
  }
  if (!OMDB_KEY) console.log('沒有設定 OMDB_KEY，略過爛番茄、Metacritic');
  console.log(`OMDb 查了 ${asked} 部`);

  top.slice(0, 15).forEach((f, i) => console.log(`${i + 1}. ${f.en} (${f.y}) ${f.v} / ${f.n} 人｜爛番茄 ${f.tom ?? '-'}｜Metacritic ${f.mc ?? '-'}`));
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), minVotes: MIN_VOTES, films: top }));
  console.log(`完成：${top.length} 部`);
}
main().catch(e => { console.error(e); process.exit(1); });
