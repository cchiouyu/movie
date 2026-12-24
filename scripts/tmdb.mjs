// 電影資料（TMDB）：海報、簡介、演員、預告片、評分、台灣上映日。App 只讀這裡抓好的結果，手機不用設定金鑰
// 由 .github/workflows/tmdb.yml 在每次更新場次之後執行，也可在本機執行：TMDB_KEY=xxxx node scripts/tmdb.mjs [full]
// 金鑰放在 GitHub 的 Secret（TMDB_KEY），只有這支程式用得到：不要寫進資料檔，也不要印在執行紀錄裡（公開資料庫的紀錄誰都看得到）
// 輸出：
// - data/tmdb.json 總表。films：三個區域有場次的片、box：票房榜、classics：經典榜、soon：台灣即將上映、
//   m：TMDB 編號 → [評分, 評分人數]（列在這裡的都有介紹檔；第三個數字是離開清單的日子，留一週再刪）
// - data/m/<TMDB 編號>.json 每部片的介紹（欄位名稱跟 TMDB 一樣，只留 App 用得到的）
// 新的片馬上查；查過的輪流更新：上映中約 6 小時、即將上映一天、票房榜一週、經典榜一個月（TMDB 規定最多存六個月）
import { readFile, writeFile, readdir, mkdir, unlink } from 'node:fs/promises';

const DATA = new URL('../data/', import.meta.url), DIR = new URL('m/', DATA), OUT = new URL('tmdb.json', DATA);
// 金鑰可以是 32 碼的「API 金鑰」、eyJ 開頭的「API 讀取存取權杖」，或從 App 設定頁複製的設定碼、連結（裡面包著金鑰，也是 eyJ 開頭）
function readKey(s) {
  s = s.replace(/^[\s\S]*#setup=/, '').replace(/[\s"']/g, '');
  try { const p = JSON.parse(Buffer.from(s, 'base64url').toString()); if (p.v === 1 && p.k) return [p.k.trim(), '設定碼裡的']; } catch {}
  return [s, ''];
}
const [KEY, FROM] = readKey(process.env.TMDB_KEY || ''), KIND = FROM + (KEY.startsWith('eyJ') ? '讀取存取權杖' : 'API 金鑰'), FULL = process.argv.includes('full');
if (!KEY) { console.log('::warning::還沒設定 TMDB_KEY，這次不抓電影資料'); process.exit(0); }
if (!/^[0-9a-f]{32}$|^eyJ[\w-]+\.[\w-]+\.[\w-]{20,}$/.test(KEY)) { console.log(`::error::TMDB_KEY 不完整或格式不對（看起來像${KIND}）：要貼 32 碼的「API 金鑰」，或 eyJ 開頭、很長的「API 讀取存取權杖」，前後都不能漏字`); process.exit(1); }

globalThis.window = globalThis;                 // s2t.js 是給網頁用的，結果掛在 window 上
await import('../vendor/s2t.js');
const s2t = globalThis.S2T;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const json = async (name, fallback) => { try { return JSON.parse(await readFile(new URL(name, DATA), 'utf8')); } catch (e) { if (fallback === undefined) throw e; return fallback; } };

/* ---------- TMDB ---------- */
let used = 0, nextAt = 0, stop = null, failRow = 0;
const fails = [];
async function tmdb(path, params = {}) {
  const url = new URL('https://api.themoviedb.org/3' + path), headers = { accept: 'application/json' };
  for (const [k, v] of Object.entries({ language: 'zh-TW', ...params })) url.searchParams.set(k, v);
  if (KEY.startsWith('eyJ')) headers.authorization = `Bearer ${KEY}`;     // v4「讀取存取權杖」；另一種是 v3「API 金鑰」
  else url.searchParams.set('api_key', KEY);
  for (let i = 0; ; i++) {
    const at = Math.max(Date.now(), nextAt);                              // 一秒最多 25 次（TMDB 的上限約 40 次）
    nextAt = at + 40;
    await sleep(at - Date.now());
    let res = null;
    try {
      used++;
      res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (res.ok) { const j = await res.json(); failRow = 0; return j; }
    } catch { res = null; }                                               // 連不上、逾時、內容不完整
    if (res?.status === 404) return null;
    if (res?.status === 401) {
      const code = (await res.json().catch(() => ({}))).status_code;                      // 只寫代號，不寫 TMDB 回應的原文
      throw stop = new Error(`TMDB_KEY 不能用（${KIND}，HTTP 401，TMDB 代號 ${code || '?'}：${{ 7: '金鑰無效', 10: '金鑰被停用', 3: '沒有權限', 14: '驗證失敗' }[code] || '不明'}），請到 GitHub 的 Secret 檢查`);
    }
    if (i >= 3 || (res && res.status < 500 && res.status !== 429)) {
      if (++failRow >= 12) stop ||= new Error('TMDB 一直連不上，先停下來，其他的下次再抓');
      throw new Error(`${path} ${res ? `HTTP ${res.status}` : '連不上'}`);                 // 只寫路徑，不寫網址（裡面有金鑰）
    }
    await sleep(Math.min(30, +res?.headers.get('retry-after') || 2 * (i + 1)) * 1000);
  }
}
// 一次 8 部。單一部片失敗就沿用上次的；連續 12 次都失敗代表 TMDB 連不上，剩下的不用再試
async function each(list, fn) {
  const q = [...list];
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (q.length && !stop) {
      const x = q.shift();
      try { await fn(x); } catch (e) { fails.push(e.message); }
    }
  }));
}

/* ---------- 片名 ---------- */
// 比對用：只留文字和數字，全形、簡體、異體字、有沒有寫「劇場版」都當成一樣
const SAME = { 祕: '秘', 臺: '台', 爲: '為', 恒: '恆', 裏: '裡', 着: '著', 週: '周' };
const norm = s => s2t(String(s || '')).normalize('NFKC').toLowerCase().replace(/[祕臺爲恒裏着週]/g, c => SAME[c]).replace(/劇場版|電影版/g, '').replace(/[^\p{L}\p{N}]/gu, '');
// 拿掉版本說明：「進擊的鼓手 4K重映」→ 進擊的鼓手、「海洋奇緣 (真人版)」→ 海洋奇緣
const NOTE = '全新|經典|數位|加碼|限定|大銀幕|修復|重映|加映|紀念|特別|導演|加長|黑白|完整|終極|真人|互動式|[一二三四五六七八九十百\\d]+[週周]年|[24]K|IMAX|3D|現場|直播|LIVE\\s*VIEWING|[國日英粵台臺韓法]語|特別場|限定場|版';
const NOTED = new RegExp(NOTE, 'i'), NOTE_END = new RegExp(`[\\s:：·・~～\\-－—]*(?:${NOTE})\\s*$`, 'i');
function bare(t) {
  let s = t.replace(/劇場版|電影版|[《》「」『』【】]/g, ' ').replace(/[+＋](?=\p{Script=Han}).*$/u, '').replace(/^\s*[（(]([^（）()]*)[）)]/, (m, x) => NOTED.test(x) ? '' : m);
  for (let p; p !== s;) { p = s; s = s.replace(/[（(\[]([^（）()\[\]]*)[）)\]]\s*$/, (m, x) => NOTED.test(x) ? '' : m).replace(NOTE_END, ''); }
  return s.replace(/\s+(?=[：:]|\s)/g, '').replace(/[\s:：~～\-－—]+$/, '').trim() || t;
}
// 兩個片名像不像：最長的相同片段占比較短的那個幾成（不到一半、或片段太短的算 0，不然「未來」會對到「未來曾來過」）
function like(a, b) {
  a = norm(a); b = norm(b);
  if (a.length > b.length) [a, b] = [b, a];
  const min = Math.max(/^[\x00-\x7f]*$/.test(a) ? 5 : 3, a.length / 2);
  for (let n = a.length; n >= min; n--) for (let i = 0; i + n <= a.length; i++) if (b.includes(a.slice(i, i + n))) return n / a.length;
  return 0;
}
const hasHan = s => /\p{Script=Han}/u.test(s || '');
const isZh = s => hasHan(s) && !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(s);
// 片名優先用中文：台灣片名 → 華語片的原文片名 → 其他地區的中文片名 → TMDB 給的（英文或原文）。跟 App 的 ensureZh 一樣
function zhTitle(d) {
  let { title, original_title: orig } = d;
  const ok = () => isZh(title) || (hasHan(title) && title !== orig);
  if (!ok() && ['zh', 'cn'].includes(d.original_language) && hasHan(orig)) [title, orig] = [orig, title];
  if (!ok()) {
    const tr = zhData(d).map(x => [x.iso_3166_1, x.data?.title]), alt = (d.alternative_titles?.titles || []).map(x => [x.iso_3166_1, x.title]);
    const get = (list, c) => list.find(([k, t]) => k === c && isZh(t))?.[1];
    title = get(tr, 'TW') || get(alt, 'TW') || get(tr, 'HK') || get(alt, 'HK') || get(tr, 'CN') || get(alt, 'CN') || get(tr, 'SG') || title;
  }
  return { title: s2t(title), original_title: orig };
}
const zhData = d => (d.translations?.translations || []).filter(x => x.iso_639_1 === 'zh');

/* ---------- 一部片的介紹：只留 App 用得到的欄位 ---------- */
const yes = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== false));
function trim(d) {
  // 沒有台灣的簡介：先用其他地區的中文簡介（轉繁體），都沒有才用英文
  const zh = d.overview || ['TW', 'HK', 'SG', 'CN'].map(c => zhData(d).find(x => x.iso_3166_1 === c)?.data?.overview).find(Boolean);
  const en = zh ? '' : (d.translations?.translations || []).filter(x => x.iso_639_1 === 'en').map(x => x.data?.overview).find(Boolean);
  const tw = (d.release_dates?.results || []).find(r => r.iso_3166_1 === 'TW');
  return yes({
    id: d.id, imdb_id: d.imdb_id, ...zhTitle(d), original_language: d.original_language, release_date: d.release_date, runtime: d.runtime || null,
    overview: zh ? s2t(zh).trim() : (en || '').trim(), overviewEn: !zh && !!en,
    poster_path: d.poster_path, backdrop_path: d.backdrop_path,
    genres: (d.genres || []).map(g => ({ id: g.id, name: g.name })),
    spoken_languages: (d.spoken_languages || []).map(l => ({ iso_639_1: l.iso_639_1 })),
    credits: {
      cast: (d.credits?.cast || []).slice(0, 15).map(c => yes({ name: c.name, character: c.character, profile_path: c.profile_path })),
      crew: (d.credits?.crew || []).filter(c => c.job === 'Director').map(c => ({ job: c.job, name: c.name })),
    },
    videos: { results: (d.videos?.results || []).filter(v => v.site === 'YouTube' && v.iso_639_1 === 'zh' && ['Trailer', 'Teaser'].includes(v.type))
      .map(v => ({ site: v.site, type: v.type, official: !!v.official, iso_639_1: v.iso_639_1, iso_3166_1: v.iso_3166_1, key: v.key })) },
    release_dates: { results: tw ? [{ iso_3166_1: 'TW', release_dates: tw.release_dates.map(r => yes({ type: r.type, release_date: r.release_date?.slice(0, 10), certification: r.certification })) }] : [] },
  });
}

/* ---------- 讀現有的資料 ---------- */
const prev = await json('tmdb.json', { films: {}, box: {}, classics: {}, soon: [], m: {} });
const ratings = (await json('ratings.json', { films: {} })).films;
const showing = new Map(), lens = [];               // lens：各區影城寫的片長
for (const a of ['taipei', 'taichung', 'tainan']) for (const f of (await json(`${a}.json`, { films: [] })).films) { if (!showing.has(f.id)) showing.set(f.id, f.title); lens.push([f.id, f.runtime || 0]); }
if (!showing.size) throw new Error('讀不到場次資料，不覆寫舊的電影資料');
const boxList = (await json('boxoffice.json', { films: [] })).films, clList = (await json('classics.json', { films: [] })).films;
const imdbOf = fid => ratings[fid]?.imdb?.id || ratings[fid]?.info?.imdb || '';
// 開眼編號的數字多半就是 IMDb 編號（少數不是）；不是開眼來的片，用片名到「近期上映」找
const digits = id => { const m = /^f[a-z]*(\d{7,9})$/i.exec(id || ''); return m ? `tt${m[1]}` : ''; };
const nextUp = new Map((await json('soon.json', { films: [] })).films.map(f => [norm(f.title), digits(f.id)]));
const guess = fid => digits(fid) || nextUp.get(norm(showing.get(fid))) || '';
await mkdir(DIR, { recursive: true });
const have = new Set((await readdir(DIR)).filter(n => /^\d+\.json$/.test(n)).map(n => parseInt(n, 10))), info = new Map();
for (const id of have) { const d = await json(`m/${id}.json`, null); if (d) info.set(id, d); }

// 每兩小時一輪，輪到誰就更新誰（用編號排，不用另外記每部片上次更新的時間）
const SLOT = Math.floor(Date.now() / 7200e3);
const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
const due = (k, every) => FULL || hash(k) % every === SLOT % every;

/* ---------- 比對：場次、票房榜上的片名是 TMDB 的哪一部 ---------- */
const LANG = { 日本: 'ja', 韓國: 'ko', 泰國: 'th', 越南: 'vi', 印尼: 'id', 中華民國: 'zh', 中國大陸: 'zh cn', 香港: 'zh cn', 美國: 'en', 英國: 'en', 澳洲: 'en', 加拿大: 'en fr', 法國: 'fr en', 德國: 'de en', 義大利: 'it en', 西班牙: 'es ca eu gl en', 印度: 'hi ta te ml kn bn en' };
const weak = [], nope = [], TW_YEAR = new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
const yearOf = r => +(r?.release_date || '').slice(0, 4) || 0;
const search = async (q, year) => (await tmdb('/search/movie', { query: q, region: 'TW', include_adult: 'false', ...(year ? { year } : {}) }))?.results || [];
async function match(title, { imdb = '', maybe = '', en = '', release = '', country = '' } = {}) {
  const qs = [...new Set([title, bare(title), en].filter(Boolean))], names = [...new Set(qs.map(norm).filter(Boolean))], y = +release.slice(0, 4) || TW_YEAR, again = NOTED.test(title);
  const same = r => names.includes(norm(r.title)) || names.includes(norm(r.original_title)), near = r => !r.release_date || Math.abs(yearOf(r) - y) <= 1;
  const alike = r => Math.max(...qs.flatMap(q => [like(q, r.title), like(q, r.original_title)])), lang = r => !LANG[country] || LANG[country].split(' ').includes(r.original_language);
  // 有 IMDb 編號最準；但開眼的連結偶爾是錯的，片名完全不像、年份又差很多就不用。maybe 是從開眼編號猜的，片名要像才用
  for (const tt of new Set([imdb, maybe].filter(Boolean))) {
    const r = (await tmdb(`/find/${tt}`, { external_source: 'imdb_id' }))?.movie_results?.[0];
    if (r && (same(r) || alike(r) || (tt === imdb && (!release || Math.abs(yearOf(r) - y) <= 2)))) return { id: r.id };
  }
  const all = [], pick = rs => { for (const r of rs) if (lang(r) && !all.some(x => x.id === r.id)) all.push(r); return rs.find(r => same(r) && near(r)); };
  for (const q of qs) {
    const rs = await search(q), r = pick(rs) || (rs.length >= 20 && pick(await search(q, y)));    // 片名很常見、結果太多：再指定年份找一次
    if (r) return { id: r.id };
  }
  // 沒有同年的同名片：看同名的舊片（其他地區的譯名、別名一樣也算），台灣上映日差不到 45 天就確定是它重映（只查前四部）
  const twDays = d => Math.min(...(d?.release_dates?.results || []).filter(x => x.iso_3166_1 === 'TW').flatMap(x => x.release_dates || []).map(x => Math.abs(Date.parse(x.release_date) - Date.parse(release)) / 864e5));
  let old;
  for (const r of [...all.filter(same), ...all.filter(r => !same(r))].slice(0, 4)) {
    const d = await tmdb(`/movie/${r.id}`, { append_to_response: 'translations,alternative_titles,release_dates' });
    if (!same(r) && ![...(d?.translations?.translations || []).map(x => x.data?.title), ...(d?.alternative_titles?.titles || []).map(x => x.title)].some(t => names.includes(norm(t)))) continue;
    if (release && twDays(d) <= 45) return { id: r.id };
    if (names[0].length > 1 || near(r)) old ||= r;    // 只有一個字的片名太容易撞名，年份也要對
  }
  // 片名寫了重映、修復，或年份相近，就是它
  if (old && (again || near(old))) return { id: old.id };
  // 不太有把握的（同名舊片、譯名或副標寫法不同）：先用，但記下來之後再重新比對
  const r = old || all.find(r => alike(r) && near(r)) || all.find(alike);
  const seen = FULL ? `　〔${all.slice(0, 4).map(r => `${r.title} ${yearOf(r) || '?'} ${r.original_language}`).join('｜') || '沒有結果'}〕` : '';
  if (r) weak.push(`${title} → ${r.title}（${yearOf(r) || '?'}，${same(r) ? '同名' : `像 ${Math.round(alike(r) * 100)}%`}）${seen}`);
  else nope.push(`${title}${seen}`);
  return r ? { id: r.id, w: 1 } : { none: 1 };
}

// 先放上次比對好的：這次沒查成（TMDB 連不上、金鑰失效）就繼續用
const carry = (keys, old) => Object.fromEntries([...keys].filter(k => old[k]).map(k => [k, old[k]]));
const boKey = f => `${f.name}|${f.release}`;
const films = carry(showing.keys(), prev.films), box = carry(boxList.map(boKey), prev.box), classics = carry(clList.map(f => f.id), prev.classics);
await each(showing.keys(), async fid => {
  const old = films[fid], tt = imdbOf(fid), x = ratings[fid] || {};
  const wrong = tt && info.get(old?.id)?.imdb_id && info.get(old.id).imdb_id !== tt;   // 後來才查到的 IMDb 編號跟比對的不是同一部
  if (old?.id && !old.w && !wrong && !FULL) return;
  if (old && !due(fid, 3)) return;                // 上次找不到、或比對得不太有把握的，約 6 小時再試一次
  films[fid] = await match(showing.get(fid), { imdb: tt, maybe: guess(fid), en: x.info?.en, release: x.info?.release });
});
const byName = new Map();                         // 片名一樣的直接用，不用再查一次
for (const [fid, x] of Object.entries(ratings)) if (imdbOf(fid) || x.info?.en) byName.set(norm(x.title), { imdb: imdbOf(fid), en: x.info?.en });
for (const [fid, t] of showing) if (films[fid]?.id && !films[fid].w) byName.set(norm(t), { id: films[fid].id });
await each(boxList, async f => {
  const k = boKey(f), old = box[k], hit = byName.get(norm(f.name));
  if (hit?.id) { box[k] = { id: hit.id }; return; }
  if (old?.id && !old.w && !FULL) return;
  if (old && !due(k, 84)) return;
  box[k] = await match(f.name, { imdb: hit?.imdb, en: hit?.en, release: f.release, country: f.country });
});
await each(clList, async f => {
  const old = classics[f.id];
  if (old?.id || (old && !due(f.id, 84))) return;
  const r = (await tmdb(`/find/${f.id}`, { external_source: 'imdb_id' }))?.movie_results?.[0];
  classics[f.id] = r ? { id: r.id } : { none: 1 };
});

/* ---------- 台灣即將上映：明天起到三個月後的月底 ---------- */
const TODAY = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const [ty, tm] = TODAY.split('-').map(Number), END = new Date(Date.UTC(ty, tm + 3, 0)).toISOString().slice(0, 10);
let soon = prev.soon.filter(m => m.release_date > TODAY);
if (!stop) try {
  // 有指定 region 時，TMDB 用（也回傳）台灣的上映日期；2|3＝院線（小規模＋正式）
  const page = n => tmdb('/discover/movie', { region: 'TW', with_release_type: '2|3', 'release_date.gte': TODAY, 'release_date.lte': END, sort_by: 'popularity.desc', page: n });
  const p1 = await page(1), all = [...p1.results], seen = new Set();
  for (let n = 2; n <= Math.min(p1.total_pages || 1, 12); n++) all.push(...(await page(n)).results);
  soon = all.filter(m => m.release_date > TODAY && m.release_date <= END && !seen.has(m.id) && seen.add(m.id));
} catch (e) { fails.push(`即將上映 ${e.message}`); }

/* ---------- 介紹檔 ---------- */
const every = new Map();                          // 編號 → 幾輪更新一次（同時在好幾份清單時用最勤的）
const want = (list, n) => { for (const x of list) if (x?.id) every.set(x.id, Math.min(n, every.get(x.id) || 1e9)); };
want(Object.values(films), 3); want(soon, 12); want(Object.values(box), 84); want(Object.values(classics), 360);
const num = new Map(), r1 = x => Math.round((x || 0) * 10) / 10;
let wrote = 0;
await each([...every].filter(([id, n]) => !info.has(id) || !prev.m[id] || due(id, n)).map(([id]) => id), async id => {
  const d = await tmdb(`/movie/${id}`, { append_to_response: 'credits,videos,release_dates,translations,alternative_titles', include_video_language: 'zh-TW,zh,en,null' });
  if (!d) return;                                 // TMDB 刪掉的片：有舊的就用舊的
  num.set(id, { v: r1(d.vote_average), n: d.vote_count || 0, pop: r1(d.popularity) });
  const x = trim(d), s = JSON.stringify(x);
  if (s !== JSON.stringify(info.get(id))) { await writeFile(new URL(`${id}.json`, DIR), s + '\n'); wrote++; }
  info.set(id, x);
});

/* ---------- 片長 ---------- */
// 影城寫的最準（TMDB 常差個十幾分鐘），App 直接用。影城沒寫、或只先填 100 分（跟 TMDB 差很多）的才補：別區影城寫的優先，都沒有才用 TMDB 的
const sure = fid => films[fid]?.id && !films[fid].w ? info.get(films[fid].id) : null;
const lenOk = (d, min) => min > 0 && !(min === 100 && d.runtime && Math.abs(d.runtime - 100) > 20);
const byHall = new Map(), rt = new Map();
for (const [fid, min] of lens) { const d = sure(fid); if (d && lenOk(d, min)) byHall.set(d.id, min); }
for (const [fid, min] of lens) { const d = sure(fid), r = d && !lenOk(d, min) ? byHall.get(d.id) || d.runtime : 0; if (r >= 30 && r < 400) rt.set(fid, r); }

/* ---------- 總表 ---------- */
const m = {}, day = Math.floor(Date.now() / 86400e3);
for (const id of every.keys()) if (info.has(id)) { const x = num.get(id), o = prev.m[id]; m[id] = x ? [x.v, x.n] : o ? o.slice(0, 2) : [0, 0]; }
// 剛離開清單的片留一週：手機上還是舊清單時點得開，場次暫時抓不到又回來的也不用重抓
for (const [id, o] of Object.entries(prev.m)) if (!m[id] && have.has(+id) && day - (o[2] || day) < 7) m[id] = [o[0], o[1], o[2] || day];
for (const id of have) if (!m[id]) await unlink(new URL(`${id}.json`, DIR));

// 台灣的院線上映日（小規模 2、正式 3；重新上映的也在裡面）：App 的「最新上映」用。比對得不太有把握的片不放，免得放到別部片的日期
const inCinemas = d => [...new Set((d.release_dates.results[0]?.release_dates || []).filter(r => (r.type === 2 || r.type === 3) && r.release_date).map(r => r.release_date))].sort();
function pack(list, old, fn) {
  const out = {};
  for (const k of Object.keys(list).sort()) {
    const x = list[k], d = info.get(x.id);
    if (x.none) out[k] = { none: 1 };
    else if (d) out[k] = { id: x.id, ...fn(d, old[k], k), ...(x.w ? { w: 1 } : {}) };   // w：片名不完全一樣，之後會再比對
    else if (m[old[k]?.id]) out[k] = old[k];                                         // 介紹這次沒抓到：先用上次的，上次也沒有就先不列，下次再補
  }
  return out;
}
const content = {
  films: pack(films, prev.films, (d, o, k) => ({ p: d.poster_path || '', pop: num.get(d.id)?.pop ?? (o?.id === d.id ? o.pop : 0), g: d.genres.map(g => g.id), ol: d.original_language || '', ...(rt.has(k) ? { rt: rt.get(k) } : {}), ...(!films[k].w && inCinemas(d).length ? { d: inCinemas(d) } : {}) })),
  box: pack(box, prev.box, d => ({ p: d.poster_path || '' })),
  classics: pack(classics, prev.classics, d => ({ t: d.title, p: d.poster_path || '' })),
  soon: soon.sort((a, b) => a.release_date.localeCompare(b.release_date) || (b.popularity || 0) - (a.popularity || 0)).map(x => {
    const d = info.get(x.id);
    if (!d) return null;
    return { id: x.id, title: d.title, original_title: d.original_title, original_language: d.original_language, poster_path: d.poster_path || '', release_date: x.release_date,
      rt: d.runtime || 0, cert: (d.release_dates.results[0]?.release_dates || []).map(r => r.certification).filter(Boolean), im: d.imdb_id || '' };
  }).filter(Boolean),
  m,
};
if (!Object.keys(m).length) { console.log(`::error::一部都沒抓到，不寫檔。${stop?.message || ''}`); process.exit(1); }
const lines = o => `{\n${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}`;
const { updated, ...before } = prev;
if (JSON.stringify(before) === JSON.stringify(content)) console.log('總表沒有變動');
else await writeFile(OUT, `{"updated":"${new Date().toISOString()}",\n"films":${lines(content.films)},\n"box":${lines(content.box)},\n"classics":${lines(content.classics)},\n"soon":[\n${content.soon.map(x => JSON.stringify(x)).join(',\n')}\n],\n"m":${JSON.stringify(m)}}\n`);

const count = o => { const v = Object.values(o); return `${v.filter(x => x.id).length}／${v.length}`; };
console.log(`查了 ${used} 次。上映中 ${count(content.films)}、票房榜 ${count(content.box)}、經典榜 ${count(content.classics)}、即將上映 ${content.soon.length}；介紹 ${Object.keys(m).length} 部，這次改了 ${wrote} 部`);
if (nope.length) console.log(`TMDB 找不到：\n  ${nope.join('\n  ')}`);
if (weak.length) console.log(`不太有把握，先用、之後再比對：\n  ${weak.join('\n  ')}`);
if (fails.length) console.log(`::warning::有 ${fails.length} 次沒抓成，沿用上次的：${[...new Set(fails)].slice(0, 5).join('、')}`);
if (stop) { console.log(`::error::${stop.message}`); if (/401/.test(stop.message)) process.exit(1); }
