// 即將上映的分級、片長：開眼電影網「近期上映」每週頁面，輸出 data/soon.json
// 跟評分排程一起跑（.github/workflows/ratings.yml）。App 的「台灣即將上映」用 IMDb 編號（開眼編號的數字部分）或片名比對。
// 分級通常上映前一兩週才會公布，所以越後面的片越多是 null
import { readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../data/soon.json', import.meta.url);
const BASE = 'https://www.atmovies.com.tw';
const UA = 'Mozilla/5.0 (personal movie rating viewer; once a day)';
const RATING = { G: '普遍級', P: '保護級', F2: '輔12級', F5: '輔15級', R: '限制級' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function get(path) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(BASE + path, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
      const body = await res.text();
      await sleep(700);
      return body;
    } catch (e) { if (i >= 2) throw e; await sleep(1500 * (i + 1)); }
  }
}

function parse(html) {
  return [...html.matchAll(/<article class="filmList">([\s\S]*?)<\/article>/g)].map(([, a]) => {
    const [, id, t] = a.match(/<div class="filmTitle">\s*<a href="\/movie\/(f\w+)\/">([^<]*)<\/a>/) || [];
    if (!id) return null;
    // 「中文片名 英文片名」：最後一段沒有中文的部分就是英文片名
    const full = decode(t), en = full.match(/\s([^\u3400-\u9fff\u3040-\u30ff]*[A-Za-z][^\u3400-\u9fff\u3040-\u30ff]*)$/)?.[1].trim() || '';
    const d = a.match(/上映日期：\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return {
      id, title: (en ? full.slice(0, full.length - en.length) : full).trim() || full, en,
      release: d ? `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}` : '',
      rating: RATING[a.match(/cer_(\w+)\.gif/)?.[1]] || null,
      runtime: +(a.match(/片長：\s*(\d+)\s*分/)?.[1] || 0) || null,
    };
  }).filter(f => f && f.release);
}

const index = await get('/movie/next/');
const weeks = [...new Set([...index.matchAll(/href="(\/movie\/next\/w\d+\/)"/g)].map(m => m[1]))];
const found = [];
let fail = 0;
for (const w of weeks) { try { found.push(...parse(await get(w))); } catch (e) { fail++; console.log(String(e)); } }
if (!found.length) throw new Error('沒有抓到任何片，不覆寫舊資料');

// 這次沒抓到的（頁面暫時抓不到、改排別週）先留著，上映一週後才清掉
const prev = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => ({ films: [] }));
const cut = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
const films = new Map(prev.films.map(f => [f.id, f]));
for (const f of found) films.set(f.id, { ...f, rating: f.rating || films.get(f.id)?.rating || null, runtime: f.runtime || films.get(f.id)?.runtime || null });
const list = [...films.values()].filter(f => f.release >= cut).sort((a, b) => a.release.localeCompare(b.release) || a.id.localeCompare(b.id));
console.log(`${weeks.length} 週（失敗 ${fail}）、${list.length} 部，有分級 ${list.filter(f => f.rating).length} 部、有片長 ${list.filter(f => f.runtime).length} 部`);
// 內容沒變就不改檔案（不多一筆提交）
if (JSON.stringify(list) === JSON.stringify(prev.films)) console.log('沒有變動');
else await writeFile(OUT, `{"updated":"${new Date().toISOString()}","films":[\n${list.map(f => JSON.stringify(f)).join(',\n')}\n]}\n`);
