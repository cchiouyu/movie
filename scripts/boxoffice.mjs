// 全國電影票房：國家影視聽中心的政府開放資料（data.gov.tw 資料集 94224，政府資料開放授權條款）
// 下載點只有「每部片的累計票房」，所以每週票房 = 這次的累計 − 上一期的累計（上一期存在 data/boxoffice.json）
// 由 GitHub Actions 每天檢查一次（.github/workflows/boxoffice.yml），官方大約每週更新一次
import { readFile, writeFile } from 'node:fs/promises';

const SRC = 'https://boxofficetw.tfai.org.tw/OpenData/statistic/since2016';
const OUT = new URL('../data/boxoffice.json', import.meta.url);
const UA = 'personal movie app (box office open data, once a day)';
const KEEP_DAYS = 180;   // 只留近半年上映的片

const res = await fetch(SRC, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(120000) });
if (!res.ok) throw new Error(`票房開放資料 HTTP ${res.status}`);
const src = await res.json();
if (!Array.isArray(src?.List) || !src.End) throw new Error('票房開放資料格式改了');
const end = src.End.slice(0, 10);

let prev = null;
try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
if (prev?.end === end) { console.log(`官方資料還是 ${end}，沒有新的一期`); process.exit(0); }

// 上一期的累計（用片名＋上映日對應）
const key = x => `${x.name}|${x.release}`;
const last = new Map((prev?.films || []).map(f => [key(f), f]));
// 官方標的日期（End）比實際收錄的內容晚，不能拿來判斷哪些是新片；改看上一期收錄到的最新上映日
const lastNewest = (prev?.films || []).reduce((m, f) => f.release > m ? f.release : m, '');
const cutoff = new Date(Date.parse(end) - KEEP_DAYS * 86400e3).toISOString().slice(0, 10);
const films = src.List
  .map(x => ({
    name: String(x.Name || '').trim(),
    country: x.Country || '',
    release: String(x.ReleaseDate || '').slice(0, 10),
    issue: x.Issue || '',
    theaters: x.TheaterCount || 0,
    total: x.TotalAmounts || 0,
    totalTickets: x.TotalTickets || 0,
  }))
  .filter(f => f.name && f.release >= cutoff)
  .map(f => {
    const p = last.get(key(f));
    // 上一期就有：相減；上一期還沒有的新片：整筆都算這一期（比較舊、晚補登的片不算，免得好幾週的票房算成一週）
    if (p) return { ...f, week: Math.max(0, f.total - p.total), weekTickets: Math.max(0, f.totalTickets - p.totalTickets) };
    if (lastNewest && f.release >= lastNewest) return { ...f, week: f.total, weekTickets: f.totalTickets };
    return f;
  })
  .sort((a, b) => b.total - a.total);

await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), end, prevEnd: prev?.end || null, films }));
console.log(`票房：${end}（上一期 ${prev?.end || '無'}），近半年 ${films.length} 部`);
for (const f of films.slice(0, 10)) console.log(`${f.name}｜累計 ${f.total}｜本期 ${f.week ?? '-'}`);
