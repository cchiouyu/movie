// 近幾年電影的 IMDb 分數表：IMDb 官方資料集（個人非商業用途免費）整理成 data/imdb.json
// 台中沒有場次的片（已下檔、台中沒上映）打開電影介紹時，前端用 IMDb 編號查這張表，就能顯示 IMDb 分數
// 由 GitHub Actions 每天跑一次（.github/workflows/imdb.yml），也可在本機執行：node scripts/imdb-recent.mjs
// - title.ratings.tsv.gz：分數、人數；title.basics.tsv.gz：類型、年份（約 200 MB，用串流讀）
// - 只留：電影、近 YEARS 年、評分人數 ≥ MIN_VOTES（太少人評的分數參考價值低，也讓檔案小一點）
import { writeFile } from 'node:fs/promises';
import { gunzipSync, createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';

const OUT = new URL('../data/imdb.json', import.meta.url);
const UA = 'Mozilla/5.0 (personal movie rating viewer; once a day)';
const YEARS = 3;
const MIN_VOTES = 100;

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
  return res;
}

async function main() {
  const rText = gunzipSync(Buffer.from(await (await get('https://datasets.imdbws.com/title.ratings.tsv.gz')).arrayBuffer())).toString('utf8');
  const votes = new Map();
  for (const line of rText.split('\n')) {
    const [id, v, n] = line.split('\t');
    const nn = parseInt(n, 10);
    if (id?.startsWith('tt') && nn >= MIN_VOTES) votes.set(id, [parseFloat(v), nn]);
  }
  const minYear = new Date().getFullYear() - YEARS;
  const rl = createInterface({ input: Readable.fromWeb((await get('https://datasets.imdbws.com/title.basics.tsv.gz')).body).pipe(createGunzip()), crlfDelay: Infinity });
  const r = {};
  for await (const line of rl) {
    const id = line.slice(0, line.indexOf('\t'));
    const vn = votes.get(id);
    if (!vn) continue;
    const [, type, , , , year] = line.split('\t');
    if ((type === 'movie' || type === 'tvMovie') && +year >= minYear) r[id] = vn;
  }
  const n = Object.keys(r).length;
  console.log(`${minYear} 年以後、評分人數 ≥ ${MIN_VOTES} 的電影：${n} 部`);
  if (n < 1000) throw new Error('資料太少，可能下載不完整');
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), minVotes: MIN_VOTES, r }));
}
main().catch(e => { console.error(e); process.exit(1); });
