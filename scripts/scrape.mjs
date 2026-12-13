// 抓取開眼電影網的台中場次，輸出 data/taichung.json
// 由 GitHub Actions 定時執行（.github/workflows/showtimes.yml），也可在本機執行：node scripts/scrape.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const BASE = 'https://www.atmovies.com.tw';
const AREA = { id: 'a04', name: '台中' };
const OUT = new URL('../data/taichung.json', import.meta.url);
const UA = 'Mozilla/5.0 (personal showtime viewer; low frequency)';
const DELAY_MS = 800;

const RATING = { G: '普遍級', P: '保護級', F2: '輔12級', F5: '輔15級', R: '限制級' };

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path) {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(BASE + path, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW' } });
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
  const re = new RegExp(`<a[^>]+href="/showtime/(t\\d+)/${AREA.id}/"[^>]*>([\\s\\S]*?)</a>`, 'g');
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

async function main() {
  let prev = null;
  try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch {}

  const theaters = parseTheaters(await get(`/showtime/${AREA.id}/`));
  if (!theaters.length) throw new Error('找不到任何影城，網頁格式可能改了');
  console.log(`影城 ${theaters.length} 間`);

  const films = new Map();
  const shows = [];
  const failed = [];

  for (const th of theaters) {
    try {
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
      console.log(`✓ ${th.name}：${pages.map(p => `${p.date} ${p.shows.length} 場`).join('、')}`);
    } catch (e) {
      failed.push(th.name);
      console.warn(`✗ ${th.name}：${e.message}`);
      // 抓失敗時沿用上次的資料，避免該影城整個消失
      if (prev) {
        th.site = prev.theaters?.find(x => x.id === th.id)?.site || null;
        for (const s of prev.shows || []) if (s.t === th.id) {
          shows.push(s);
          const f = prev.films?.find(x => x.id === s.f);
          if (f && !films.has(f.id)) films.set(f.id, f);
        }
      }
    }
  }

  if (!shows.length) throw new Error('沒有抓到任何場次，不覆寫舊資料');

  // 去除重複、排序
  const key = s => `${s.d}|${s.t}|${s.f}|${s.time}|${s.v.join('/')}`;
  const uniq = [...new Map(shows.map(s => [key(s), s])).values()]
    .sort((a, b) => a.d.localeCompare(b.d) || a.time.localeCompare(b.time));
  const usedFilms = new Set(uniq.map(s => s.f));

  const content = {
    failed,
    theaters,
    films: [...films.values()].filter(f => usedFilms.has(f.id)),
    shows: uniq,
  };
  // 內容沒變就不改檔案，避免每次排程都產生一個 commit
  if (prev && JSON.stringify({ failed: prev.failed, theaters: prev.theaters, films: prev.films, shows: prev.shows }) === JSON.stringify(content)) {
    console.log('場次沒有變動');
    return;
  }
  const data = {
    area: AREA.name,
    source: '開眼電影網 atmovies.com.tw',
    updated: new Date().toISOString(),
    ...content,
  };
  await mkdir(new URL('.', OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data));
  console.log(`完成：${data.films.length} 部電影、${uniq.length} 場${failed.length ? `，失敗 ${failed.join('、')}` : ''}`);
}

main().catch(e => { console.error(e); process.exit(1); });
