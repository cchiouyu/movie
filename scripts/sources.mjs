// 各影城官網的場次解析。每個來源回傳統一格式：
// { title, d: 'YYYY-MM-DD', time: 'HH:MM', labels: [], room, runtime }
// 抓不到或格式改了就丟出錯誤，由主程式退回用開眼的資料。

const UA = 'Mozilla/5.0 (personal showtime viewer; low frequency)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchText(url) {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const html = await res.text();
      await sleep(800);
      return html;
    } catch (e) {
      lastErr = e;
      await sleep(2000 * (i + 1));
    }
  }
  throw lastErr;
}

const text = s => String(s)
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ').trim();

const pad = n => String(n).padStart(2, '0');

// 台北時間的今天
function todayTW() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}
// 只有月日時推算年份（跨年時 1 月屬於明年）
function inferDate(m, d) {
  const t = todayTW();
  let y = +t.slice(0, 4);
  const cm = +t.slice(5, 7);
  if (cm >= 11 && m <= 2) y++;
  else if (cm <= 2 && m >= 11) y--;
  return `${y}-${pad(m)}-${pad(d)}`;
}
function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const runtimeOf = s => {
  const hm = String(s).match(/(\d+)\s*時\s*(\d+)\s*分/);
  if (hm) return +hm[1] * 60 + +hm[2];
  const m = String(s).match(/(\d+)\s*分/);
  return m ? +m[1] : null;
};

// 語言標示統一成開眼的寫法
function langLabel(s) {
  const t = s.trim();
  const map = { '中文發音': '中文版', '英文發音': '英文版', '日語配音': '日語版', '日文發音': '日文版', '中文': '中文版', '英文': '英文版', '中英文版': '中英文版' };
  return map[t] || t;
}

/* ===== 日日新影城 srm.com.tw ===== */
export async function srm() {
  const html = await fetchText('https://srm.com.tw/product.php?_path=product_showtimes');
  const HALL = { master: '至尊廳', star: '星光廳' };
  const out = [];
  const items = html.split('class="showtime-item"').slice(1);
  if (!items.length) throw new Error('日日新：找不到電影區塊');
  for (const b of items) {
    const title = text(b.match(/class="m_title">([^<]+)/)?.[1] || '');
    if (!title) continue;
    const runtime = runtimeOf(b.match(/片長：\s*(?:<[^>]+>)*\s*(\d+\s*分)/)?.[1] || '');
    const panes = b.split(/id="jump\d+_(\d{4}-\d{2}-\d{2})"/);
    for (let i = 1; i < panes.length; i += 2) {
      const d = panes[i];
      const groups = panes[i + 1].split("class='dateMovie'").slice(1);
      for (const g of groups) {
        const label = text(g.match(/<\/span>\s*([^<]+)<\/b>/)?.[1] || '');
        for (const m of g.matchAll(/class='float-left info'>(\d{1,2}):(\d{2})<\/span>(?:<span[^>]*>)?\s*(?:<img src='[^']*cinema_pic\/(\w+)\.png')?/g)) {
          const labels = [];
          if (label && label !== title) labels.push(langLabel(label));
          if (HALL[m[3]]) labels.push(HALL[m[3]]);
          out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels, room: null, runtime });
        }
      }
    }
  }
  return out;
}

/* ===== 全球影城 ucc-cinema.com.tw（二輪，一週同樣的時刻） ===== */
export async function ucc() {
  const html = await fetchText('https://www.ucc-cinema.com.tw/product.html');
  const out = [];
  // 「即將上映」之後的都不是本週場次
  const nowPart = html.split(/COMING/)[0];
  const blocks = nowPart.split('class="col-4"').slice(1);
  if (!blocks.length) throw new Error('全球：找不到電影區塊');
  const today = todayTW();
  for (const b of blocks) {
    const title = text(b.match(/font-size:\s*22px[^>]*>([^<]+)</)?.[1] || '');
    if (!title || /配片/.test(title)) continue;
    const t = text(b);
    const range = t.match(/(\d{1,2})\/(\d{1,2})\s*~\s*(\d{1,2})\/(\d{1,2})/);
    if (!range) continue;
    const from = inferDate(+range[1], +range[2]);
    const to = inferDate(+range[3], +range[4]);
    const until = t.match(/上映至\s*(\d{1,2})\/(\d{1,2})/);
    const end = until ? [to, inferDate(+until[1], +until[2])].sort()[0] : to;
    const runtime = runtimeOf(t);
    // 片長之後的才是時刻
    const after = t.slice(t.search(/\d+\s*時\s*\d+\s*分/) + 1);
    const times = [...after.matchAll(/(\d{1,2})[：:](\d{2})/g)].map(m => `${pad(m[1])}:${m[2]}`);
    if (!times.length) continue;
    for (let d = from < today ? today : from; d <= end; d = addDays(d, 1)) {
      for (const time of times) out.push({ title, d, time, labels: [], room: null, runtime });
    }
  }
  return out;
}

/* ===== 時代數位3D影城 timescinema.com.tw ===== */
export async function times() {
  const BASE = 'https://www.timescinema.com.tw/';
  const first = await fetchText(BASE + 'times.php');
  const dates = [...first.matchAll(/times\.php\?showtimes=(\d+)&pageNum_showtimes=0"[^>]*>\s*(\d{1,2})月(\d{1,2})日/g)]
    .map(m => ({ id: m[1], d: inferDate(+m[2], +m[3]) }));
  if (!dates.length) throw new Error('時代：找不到日期');
  const out = [];
  for (const { id, d } of dates) {
    let page = 0, last = 0;
    do {
      const html = await fetchText(`${BASE}times.php?pageNum_times_sort=${page}&showtimes=${id}&pageNum_showtimes=0`);
      for (const m of html.matchAll(new RegExp(`pageNum_times_sort=(\\d+)&(?:amp;)?showtimes=${id}`, 'g'))) last = Math.max(last, +m[1]);
      for (const b of html.split('class="times_sort_title"').slice(1)) {
        const raw = text(b.match(/>([^<]+)</)?.[1] || '');
        if (!raw) continue;
        // 「沙丘：第三部(數位版)」「歡迎光臨魔法秘境(數位版)中英文版」
        const labels = [];
        let title = raw.replace(/[（(]([^）)]+)[）)]/g, (_, x) => { if (!/^數位版?$/.test(x.trim())) labels.push(x.trim()); return ' '; });
        const tail = title.match(/\s(\S*版)\s*$/);
        if (tail) { labels.push(langLabel(tail[1])); title = title.slice(0, tail.index); }
        title = title.replace(/\s+/g, ' ').trim();
        const room = text(b.match(/廳別：([^<]+)/)?.[1] || '') || null;
        const runtime = runtimeOf(b.match(/片長：([^<]+)/)?.[1] || '');
        for (const m of b.matchAll(/>\s*(\d{1,2}):(\d{2})\s*</g)) {
          out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels, room, runtime });
        }
      }
      page++;
    } while (page <= last);
  }
  return out;
}

// 影城名稱（開眼上的）→ 來源
export const OFFICIAL = {
  '日日新影城': { name: '日日新官網', fn: srm, site: 'https://srm.com.tw/product.php?_path=product_showtimes' },
  '全球影城': { name: '全球官網', fn: ucc, site: 'https://www.ucc-cinema.com.tw/product.html', keepAtmoviesLabels: true },
  '時代數位3D影城': { name: '時代官網', fn: times, site: 'https://www.timescinema.com.tw/times.php' },
};
