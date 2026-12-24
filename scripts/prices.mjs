// 特殊廳的官方票價 → data/prices.json。每月 1、15 號各影城官網對一次，官網改價 App 就跟著改。
// halls＝2D 全票、d3＝3D 全票、long＝片長加價 [滿幾分鐘, 加多少, 之後每幾分鐘, 再加多少]，App 照每一場的版本和片長算出那一場的全票
// - 秀泰：官網的公開資料；美麗華、國賓：官網的票價頁；威秀：官網的影城介紹頁（擋國外主機，要經代抓服務 relay/）
// - 這次讀不到的影城沿用上次的；數字跟上次差太多當成讀錯，也沿用上次的
// - 新光官網擋雲端主機，讀不到，票價手動寫在下面的 SKC
// - 官網沒列的不寫，App 顯示「—」：站前秀泰的 4DX、日日新至尊廳、豐原 in89 的 BOOM
import fs from 'node:fs';
import { fetchText, fetchRelay, text } from './sources.mjs';

const FILE = new URL('../data/prices.json', import.meta.url);
const old = (() => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } })();
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 官網上的寫法 → App 的廳名（app.js 的 HALL_CATS）。順序重要：ULTRA 4DX 要在 4DX 前面
const HALLS = [
  [/ULTRA/i, 'ULTRA 4DX'], [/4DX/i, '4DX'], [/MX4D/i, 'MX4D'], [/SCREEN ?X/i, 'ScreenX'], [/IMAX/i, 'IMAX'], [/TITAN/i, 'TITAN'], [/D-?BOX/i, 'D-BOX'],
  [/Dolby ?Cinema/i, 'Dolby Cinema'], [/Dolby ?Vision/i, 'Dolby Vision+Atmos'], [/ATMOS|國賓鉅院/i, '杜比 ATMOS'], [/LED|Miraclass/i, 'LED'],
  [/MUCROWN/i, 'MUCROWN'], [/GOLD ?CLASS/i, 'Gold Class'], [/REMMI/i, 'REMMI'], [/丹普/, '丹普'], [/金鑽/, '金鑽貴賓廳'], [/巨幕/, '巨幕'],
  [/LUXE/i, 'LUXE'], [/OSIM|天王廳/i, 'BOX-OSIM 天王廳'],
];
// 3D 的票價先記成「3D 廳名」，最後存檔時再分開
const hallOf = s => { const k = HALLS.find(([re]) => re.test(s))?.[1]; return k && (/3D/.test(s) ? '3D ' : '') + k; };
const num = s => +(String(s).replace(/,/g, '').match(/\d{3,4}/)?.[0] || 0);

// 片長加價寫在票價表下面，例如「片長 150分鐘(含)以上之電影需加價NT$20，每增加30分鐘需另再加價NT$10」→ [150, 20, 30, 10]
const LONG = [150, 20, 30, 10], long = { ...old.long };
function setLong(tid, s) {
  const m = s.match(/片長\s*(?:超過)?\s*(?:(\d+)\s*小時)?\s*(\d+)\s*分鐘[^。]*?(?:加價|加收|調整)\D{0,8}(\d+)[^。]*?每(?:增加|超過)\s*(\d+)\s*分鐘\D{0,12}(\d+)/);
  const r = m && [(+m[1] || 0) * 60 + +m[2], +m[3], +m[4], +m[5]], was = long[tid] || LONG;
  const ok = r && r[0] >= 100 && r[0] <= 240 && r[1] <= 100 && r[2] >= 10 && r[2] <= 60 && r[3] <= 100;
  if (!ok) console.warn(`⚠ ${tid} 沒有找到片長加價，沿用 ${was}`);
  else if (`${r}` !== `${was}`) console.log(`改價：${tid} 片長加價 ${was} → ${r}`);
  long[tid] = ok ? r : was;
}

// 影城用開眼的編號（跟場次資料一樣）。每個來源回傳 { 影城: { 廳: 票價 } }，套票寫成 [票價, 說明]，長片也要加價的套票是 [票價, 說明, 1]

/* ===== 新光（手動，2026/12/24）===== */
// 三間都照官網「影城介紹」的票價公告（3D +60、長片 +20），天王廳只賣套票，公告也寫明長片要加價
const SKC = {
  t02d04: { '杜比 ATMOS': 380, 'BOX-OSIM 天王廳': [900, '套票', 1] },
  t04401: { MX4D: 560, 'Dolby Vision+Atmos': 400, LUXE: 370 },
  t06607: { 'Dolby Vision+Atmos': 380, LUXE: 350 },
};

/* ===== 秀泰 ===== */
// 公開資料只有 2D 的價錢。加價寫在官網「票價說明」頁的表格下面（寫死在網頁程式裡，所以這裡也手動寫）：
// 3D +60（大巨蛋 +70）；片長超過 2.5／3／3.5 小時 +20／+30／+40（就是 LONG）；HFR +10（還沒有這種場次，沒算）
const SHOWTIMES = { 大巨蛋: 't02a13', 欣欣: 't02d03', 樹林: 't02e13', 站前: 't04410', 文心: 't04411' };
async function showtimes() {
  const j = JSON.parse(await fetchText('https://capi.showtimes.com.tw/4/app/bootstrap')), out = {};
  for (const c of (j.payload || j).corporations || []) {
    const tid = SHOWTIMES[Object.keys(SHOWTIMES).find(k => c.name.includes(k))];
    if (!tid) continue;
    const o = out[tid] = {};
    for (const { format, prices } of c.meta?.ticketTypes || []) {
      const k = hallOf(format), p = num(prices?.find(x => x.t === '全票')?.p);
      const set = format.match(/[（(]([^）)]*套票)[）)]/)?.[1];
      if (k && p && !o[k]) o[k] = set ? [p, set] : p;      // 丹普只賣套票，先列單人的
    }
    for (const k of Object.keys(o)) if (!k.startsWith('3D ') && !Array.isArray(o[k])) o['3D ' + k] ||= o[k] + (tid === SHOWTIMES.大巨蛋 ? 70 : 60);
    long[tid] = LONG;
  }
  if (!Object.keys(out).length) throw new Error('資料格式改了');
  return out;
}

/* ===== 美麗華 ===== */
async function miramar() {
  const o = {}, html = await fetchText('https://www.miramarcinemas.tw/Home/dazhiprice'), d3 = +(text(html).match(/3D版本需加價\D{0,3}(\d+)/)?.[1] || 0);
  for (const tr of html.split(/<tr[\s>]/).slice(1)) {
    const c = tr.split('</td>').map(text), k = hallOf(c[0]);      // 欄位：廳別｜早場｜全票｜優待
    if (k && num(c[2]) && !o[k]) { o[k] = num(c[2]); if (d3) o['3D ' + k] ||= o[k] + d3; }      // 表上只有 2D，3D 寫在下面「3D版本需加價$70元」
  }
  setLong('t02d05', text(html));
  return { t02d05: o };
}

/* ===== 國賓 ===== */
// 每個廳一張表，表頭是版本（數位2D版、D-BOX 3D版、ATMOS 2D版…）。「數位2D版」看這張表是哪個廳：國賓鉅院（ATMOS 廳）、金鑽貴賓廳
// 片長加價另外寫在一則公告裡
const AMB = { t02b01: 'b1', t02e10: 'a9', t02e11: 'a10' };
async function ambassador() {
  const out = {}, note = await fetchText('https://www.ambassador.com.tw/home/NewsContent?ID=577').then(text, () => '');
  for (const [tid, page] of Object.entries(AMB)) {
    setLong(tid, note);
    const html = await fetchText(`https://www.ambassador.com.tw/home/theater_intro_${page}`), s = html.slice(html.lastIndexOf('票價資訊')), o = out[tid] = {};
    const tabs = Object.fromEntries([...s.matchAll(/<a [^>]*href="#(panel\d+)"[^>]*>([\s\S]*?)<\/a>/g)].map(m => [m[1], text(m[2])]));
    for (const [, id, body] of s.matchAll(/id="(panel\d+)"([\s\S]*?)(?=id="panel\d+"|$)/g)) {
      const rows = body.split(/<tr[\s>]/).slice(1).map(r => r.split(/<\/t[hd]>/).map(text)), head = rows.find(r => r[0] === '票種'), full = rows.find(r => r[0] === '全票');
      if (head && full) head.forEach((h, i) => {
        const k = /[23]D/.test(h) && hallOf(/^數位/.test(h) ? `${tabs[id]} ${h}` : h);
        if (k && num(full[i]) && !o[k]) o[k] = num(full[i]);
      });
    }
  }
  return out;
}

/* ===== 威秀 ===== */
// 票價寫成「【數位IMAX票價】全 票：410元 …」一段一段。官網偶爾回 403，隔一下再試
const VS = {
  t02a01: 'detail.aspx?id=1', t02e12: 'detail.aspx?id=5', t02e07: 'detail.aspx?id=4', t02e21: 'detail.aspx?id=28', t02a11: 'detail2.aspx?id=23',
  t04407: 'detail.aspx?id=11', t04409: 'detail.aspx?id=26', t04402: 'detail2.aspx?id=12', t06609: 'detail.aspx?id=15', t06610: 'detail.aspx?id=16',
};
async function vieshow() {
  if (!process.env.RELAY_URL) throw new Error('沒有設定代抓服務');
  const out = {};
  let todo = Object.keys(VS), why;
  for (let round = 0; round < 4 && todo.length; round++) {
    if (round) await sleep(+process.env.REST || 40000);
    const again = [];
    for (const tid of todo) {
      try {
        const html = await fetchRelay('https://www.vscinemas.com.tw/theater/' + VS[tid]), s = text(html.slice(Math.max(0, html.indexOf('票價資訊')))), o = {};
        for (const part of s.split('【').slice(1)) {
          const [name, body = ''] = part.split('】'), k = hallOf(name), p = num(body.match(/全\s*票\s*[：:]\s*([\d,]+)/)?.[1]);
          if (k && p && !o[k]) o[k] = p;
          const d3 = num(body.match(/3D版\s*全\s*票\s*[：:]\s*([\d,]+)/)?.[1]);      // Gold Class 的 3D 寫在同一段：「一般全票：650元 … 3D版全票：750元」
          if (k && d3) o['3D ' + k] ||= d3;
        }
        if (!Object.keys(o).length) throw new Error(`沒有找到票價（網頁 ${html.length} 字）`);
        setLong(tid, s);
        out[tid] = o;
      } catch (e) { why = e; again.push(tid); }
    }
    todo = again;
  }
  if (todo.length) console.warn(`⚠ 威秀這幾間沒讀到，沿用上次的：${todo.join('、')}（${why.message}）`);
  return out;
}

const now = {};      // 影城 → 廳（3D 的是「3D 廳名」）→ 票價
for (const [pre, set] of [['', old.halls], ['3D ', old.d3]]) for (const [k, o] of Object.entries(set || {})) for (const tid in o) (now[tid] ||= {})[pre + k] = o[tid];
for (const [tid, o] of Object.entries(SKC)) {
  now[tid] = { ...o, ...Object.fromEntries(Object.entries(o).filter(([, p]) => !Array.isArray(p)).map(([k, p]) => ['3D ' + k, p + 60])) };
  long[tid] = LONG;
}
const price = x => Array.isArray(x) ? x[0] : x;
let ok = 0;
for (const r of await Promise.allSettled(Object.entries({ 秀泰: showtimes, 美麗華: miramar, 國賓: ambassador, 威秀: vieshow }).map(async ([name, fn]) => {
  try { return [name, await fn()]; } catch (e) { throw new Error(`${name}：${e.message}`); }
}))) {
  if (r.status === 'rejected') { console.warn(`⚠ ${r.reason.message}，沿用上次的`); continue; }
  const [name, got] = r.value;
  for (const [tid, o] of Object.entries(got)) {
    if (!Object.keys(o).length) { console.warn(`⚠ ${name} ${tid} 沒有找到票價，沿用上次的`); continue; }
    ok++;
    const was = now[tid] || {};
    for (const k in o) {
      const a = price(was[k]), b = price(o[k]);
      if (a && (b < a * .6 || b > a * 1.7)) { console.warn(`⚠ ${name} ${tid} ${k}：${a} → ${b} 差太多，先不改`); o[k] = was[k]; } else if (a !== b) console.log(`${a ? '改價' : '新增'}：${name} ${tid} ${k} ${a ? a + ' → ' : ''}${b}`);
    }
    for (const k in was) if (!(k in o)) console.log(`拿掉：${name} ${tid} ${k}（官網沒列了）`);
    now[tid] = o;
  }
}
if (!ok) throw new Error('每一家都讀不到，不更新');
const tids = Object.keys(now).sort(), pick = pre => HALLS.map(([, k]) => [k, tids.filter(t => now[t][pre + k]).map(t => [t, now[t][pre + k]])]).filter(([, l]) => l.length);
const rows = l => `{\n${l.map(([k, o]) => ` ${JSON.stringify(k)}:${JSON.stringify(Array.isArray(o[0]) ? Object.fromEntries(o) : o)}`).join(',\n')}\n}`;
const halls = pick(''), d3 = pick('3D ');
fs.writeFileSync(FILE, `{"checked":"${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)}","halls":${rows(halls)},"d3":${rows(d3)},"long":${rows(tids.filter(t => long[t]).map(t => [t, long[t]]))}}\n`);
console.log(`票價：${ok} 間影城讀到，共 ${[...halls, ...d3].reduce((n, [, l]) => n + l.length, 0)} 筆`);
