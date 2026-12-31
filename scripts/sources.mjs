// 各影城官網的場次解析。每個來源回傳統一格式：
// { title, d: 'YYYY-MM-DD', time: 'HH:MM', labels: [], room, runtime }
// 抓不到或格式改了就丟出錯誤，由主程式退回用開眼的資料。

const UA = 'Mozilla/5.0 (personal showtime viewer; low frequency)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function fetchText(url, rest = 800) {
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'zh-TW' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      const html = await res.text();
      await sleep(rest);
      return html;
    } catch (e) {
      lastErr = e;
      await sleep(2000 * (i + 1));
    }
  }
  throw lastErr;
}

// 透過台灣機房的代抓服務（relay/）抓擋國外主機的網站；沒設定就丟錯，主程式會退回開眼
export async function fetchRelay(url, { method = 'GET', form } = {}) {
  const relay = process.env.RELAY_URL, token = process.env.RELAY_TOKEN;
  if (!relay || !token) throw new Error('沒有設定 RELAY_URL／RELAY_TOKEN');
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(relay.replace(/\/$/, '') + '/?url=' + encodeURIComponent(url), {
        method,
        headers: { 'x-relay-token': token, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        body: form ? new URLSearchParams(form).toString() : undefined,
        signal: AbortSignal.timeout(40000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}：${(await res.text()).slice(0, 100)}`);
      const html = await res.text();
      await sleep(800);
      return html;
    } catch (e) {
      lastErr = e;
      await sleep(3000 * (i + 1));
    }
  }
  throw lastErr;
}

export const text = s => String(s)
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

/* ===== 川流資訊做的影城網站：日日新 srm.com.tw、親親 ccmovie.com.tw ===== */
// 每場用小圖示標廳別，網頁上方有圖例（圖示 → 廳名）
function chuanliu(base, label) {
  return async function () {
    const html = await fetchText(base + '/product.php?_path=product_showtimes');
    // 圖例：「N廳」是廳號，「一般廳」不標，其他（星光廳、至尊廳）當成特別廳標籤
    const legend = {};
    for (const m of html.matchAll(/cinema_pic\/(\w+)\.png["'][^>]*>\s*([^<\s][^<]*?)\s*</g)) legend[m[1]] = m[2].trim();
    const hallOf = icon => {
      const name = legend[icon];
      if (!name || name === '一般廳') return {};
      return /^[一二三四五六七八九十0-9]+廳$/.test(name) ? { room: name } : { label: name };
    };
    const out = [];
    const items = html.split('class="showtime-item"').slice(1);
    if (!items.length) throw new Error(`${label}：找不到電影區塊`);
    for (const b of items) {
      const title = text(b.match(/class="m_title">([^<]+)/)?.[1] || '');
      if (!title) continue;
      const runtime = runtimeOf(b.match(/片長：\s*(?:<[^>]+>)*\s*(\d+\s*分)/)?.[1] || '');
      const panes = b.split(/id="jump\d+_(\d{4}-\d{2}-\d{2})"/);
      for (let i = 1; i < panes.length; i += 2) {
        const d = panes[i];
        const groups = panes[i + 1].split("class='dateMovie'").slice(1);
        for (const g of groups) {
          const glabel = text(g.match(/<\/span>\s*([^<]+)<\/b>/)?.[1] || '');
          for (const m of g.matchAll(/class='float-left info'>(\d{1,2}):(\d{2})<\/span>(?:<span[^>]*>)?\s*(?:<img src=['"]?[^'" >]*cinema_pic\/(\w+)\.png)?/g)) {
            const labels = [];
            // 「2D-英語」「3D-國語」「中文發音」「『3D』片名」「英文發音(最後一天)」→ 拆成 3D、語言版本、說明；2D 不標
            for (const part of glabel.split(title).join('-').split(/[-－（()）『』「」【】]+/).map(x => x.trim()).filter(Boolean)) {
              if (/^(2D|數位|開放現場預.*)$/i.test(part)) continue;
              labels.push(/^[^\s]+語$/.test(part) ? part + '版' : langLabel(part));
            }
            const h = hallOf(m[3]);
            if (h.label) labels.push(h.label);
            out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels, room: h.room || null, runtime });
          }
        }
      }
    }
    return out;
  };
}
export const srm = chuanliu('https://srm.com.tw', '日日新');
export const ccmovie = chuanliu('https://www.ccmovie.com.tw', '親親');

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
        // 「沙丘：第三部(數位版)」「歡迎光臨魔法秘境(數位版)中英文版」。
        // 「(數位版&3D版)」是兩種都有：每一場是哪一種寫在時間後面「12:40(3D)」，廳別寫在那一排最後「←2館E廳」
        const mark = x => /^數位版?$/.test(x) ? [] : [/^\S{1,2}語$/.test(x) ? x + '版' : langLabel(x)];
        const kinds = [], notes = [];
        let title = raw.replace(/[（(]([^）)]+)[）)]/g, (_, x) => { if (!/[&＆]/.test(x)) kinds.push(...mark(x.trim())); return ' '; });
        const tail = title.match(/\s(\S*版)\s*$/);
        if (tail) { notes.push(langLabel(tail[1])); title = title.slice(0, tail.index); }
        title = title.replace(/\s+/g, ' ').trim();
        const halls = text(b.match(/廳別：([^<]+)/)?.[1] || '').split(/[&＆、]/).map(x => x.trim()).filter(Boolean);
        const runtime = runtimeOf(b.match(/片長：([^<]+)/)?.[1] || '');
        for (const tr of b.slice(0, b.indexOf('</table>')).split(/<tr[\s>]/).slice(1)) {
          const row = text(tr.slice(0, tr.indexOf('</tr>')).replace(/<\/td>/g, '｜'));
          const room = row.match(/(?:&larr;|←)\s*([^｜]*?廳)/)?.[1] || (halls.length === 1 ? halls[0] : null);
          for (const m of row.matchAll(/(\d{1,2}):(\d{2})((?:\s*[（(][^）)]*[）)])*)/g)) {
            const own = [...m[3].matchAll(/[（(]\s*([^）)]+?)\s*[）)]/g)].map(x => x[1]);
            out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels: [...(own.length ? own.flatMap(mark) : kinds), ...notes], room, runtime });
          }
        }
      }
      page++;
    } while (page <= last);
  }
  return out;
}

/* ===== 威秀 vscinemas.com.tw（經代抓服務）===== */
// 片名前面的括號標版本：(IMAX 夜貓場)、(TITAN 日)、(GC 數位)、(數位 國)…；沒有廳號
// IV＝INFINITY VISION（迪士尼認證的大銀幕場次）
const VS_TOKEN = {
  數位: null, 待定: null, IV: 'INFINITY VISION', DIG: null, '2D': null,
  IMAX: 'IMAX版', TITAN: 'TITAN廳', ATMOS: '杜比ATMOS廳', GC: 'Gold Class', '4DX': '4DX', MX4D: 'MX4D',
  國: '國語版', 英: '英語版', 日: '日語版', 韓: '韓語版', 粵: '粵語版', 中: '中文版', 現: '現場直播',
};
function vieshow(codes) {
  return async function () {
    const out = [];
    let found = 0;
    const why = [];
    for (const code of codes) {
      const html = await fetchRelay('https://www.vscinemas.com.tw/ShowTimes/ShowTimes/GetShowTimes', { method: 'POST', form: { CinemaCode: code } });
      const blocks = html.split(/class="col-xs-12 LangTW MovieName">/).slice(1);
      const before = out.length;
      found += blocks.length;   // 同一間分成好幾個代碼時（例如 Gold Class 另外列），有的可能剛好沒有場次
      for (const b of blocks) {
        let raw = text(b.slice(0, b.indexOf('</strong>')));
        const labels = [];
        const pre = raw.match(/^[（(]([^）)]*)[）)]\s*/);
        if (pre) {
          raw = raw.slice(pre[0].length);
          for (const tok of pre[1].split(/\s+/).filter(Boolean)) {
            if (tok in VS_TOKEN) { if (VS_TOKEN[tok]) labels.push(VS_TOKEN[tok]); }
            else labels.push(tok);
          }
        }
        // 片名前偶爾有內部代號「J-」「A-」
        const title = raw.replace(/\s*[（(](普遍級|保護級|輔\d+級|輔導\S*級|限制級|待定)[）)]\s*$/, '')
          .replace(/^[A-Z]-(?!(?:MEN|Men)\b)/, '').trim();
        // 日期段落：「12月16日 星期三」後面接時間；凌晨場標「(隔日)」但仍列在前一天（同開眼）
        const parts = b.split(/class="col-xs-12 LangTW RealShowDate">/).slice(1);
        for (const part of parts) {
          const dm = text(part.slice(0, part.indexOf('</strong>'))).match(/(\d{1,2})月(\d{1,2})日/);
          if (!dm) continue;
          const d = inferDate(+dm[1], +dm[2]);
          const info = part.split('SessionTimeInfo')[1] || '';
          // 大部分影城的時間後面接 <br>；台南南紡沒有，另外認
          let times = [...info.matchAll(/>\s*(\d{1,2}):(\d{2})\s*<br/g)];
          if (!times.length) times = [...part.matchAll(/>\s*(\d{1,2}):(\d{2})(?!\d)/g)];
          for (const m of times) {
            out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels: [...labels], room: null, runtime: null });
          }
        }
      }
      if (out.length === before) why.push(`${code}：${blocks.length} 部片、0 場，網頁 ${html.length} 字「${html.slice(Math.max(0, html.search(/\d{1,2}:\d{2}/) - 500)).replace(/\s+/g, ' ').slice(0, 900)}」`);
    }
    if (!found || !out.length) throw new Error(`威秀找不到場次（${why.join('；')}）`);
    return out;
  };
}

/* ===== 王牌映画 acecinema.com.tw（經代抓服務）===== */
// 「全部場次」一頁列出每部片每天的時間；全部都是一般影廳
export async function ace() {
  const html = await fetchRelay('https://www.acecinema.com.tw/movie/all');
  const blocks = html.split('class="col-xs-12 padding_0 movie_list"').slice(1);
  if (!blocks.length) throw new Error('王牌：找不到電影');
  const out = [];
  for (const b of blocks) {
    let raw = text(b.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] || '');
    if (!raw) continue;
    const labels = [];
    const pre = raw.match(/^[（(]([^）)]*)[）)]\s*/);
    if (pre) {
      raw = raw.slice(pre[0].length);
      for (const tok of pre[1].split(/\s+/).filter(Boolean)) {
        if (tok in VS_TOKEN) { if (VS_TOKEN[tok]) labels.push(VS_TOKEN[tok]); }
        else labels.push(tok);
      }
    }
    const title = raw.trim();
    const runtime = runtimeOf(b.match(/class="txt_gray">([^｜<]+)/)?.[1] || '');
    for (const row of b.split('<th class="hidden-xs">').slice(1)) {
      const dm = row.match(/^(\d{4})\/(\d{2})\/(\d{2})/);
      if (!dm) continue;
      const td = row.slice(row.indexOf('</p>') + 4, row.indexOf('</td>'));
      for (const m of td.matchAll(/(\d{1,2}):(\d{2})/g)) {
        out.push({ title, d: `${dm[1]}-${dm[2]}-${dm[3]}`, time: `${pad(m[1])}:${m[2]}`, labels: [...labels], room: null, runtime });
      }
    }
  }
  return out;
}

/* ===== in89 豐原 in89cinemax.com ===== */
// 網頁是 Vue，場次從 fengyuan.in89.com.tw 的 API 讀（不需登入）
export async function in89() {
  const API = 'https://fengyuan.in89.com.tw/api/';
  const post = async (page, form) => {
    const res = await fetch(`${API}${page}?method=${form.method}`, {
      method: 'POST',
      headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`in89 HTTP ${res.status}`);
    return res.json();
  };
  const sid = (await post('api_member.php', { method: 'getSessionID' })).data;
  const data = await post('api_movie.php', { method: 'getStagesByDate', session_id: sid, tk: Date.now() });
  if (!data?.movies || !data?.stages) throw new Error('in89：格式不同');
  const stages = [];
  const walk = o => {
    if (Array.isArray(o)) for (const x of o) { if (x && x.movie_show_time) stages.push(x); else walk(x); }
    else if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v);
  };
  walk(data.stages);
  // 同一部片有不同語言版本時才標語言
  const langs = {};
  for (const m of Object.values(data.movies)) (langs[m.movie_group_id] ||= new Set()).add(m.movie_lang_desc);
  const seen = new Set(), out = [];
  for (const st of stages) {
    if (seen.has(st.stage_id)) continue;
    seen.add(st.stage_id);
    const m = data.movies[st.movie_id];
    if (!m) continue;
    const labels = [];
    const play = String(m.movie_play_desc || '').replace(/2D|數位/g, '').trim();
    if (play) labels.push(play);
    if (langs[m.movie_group_id].size > 1 && m.movie_lang_desc) labels.push(langLabel(m.movie_lang_desc + '版'));
    const roomName = String(st.theater_film_name || '').trim();
    let room = null;
    if (/^\d+廳$/.test(roomName)) room = String(+roomName.replace('廳', '')) + '廳';
    else if (roomName) labels.push(roomName); // BOOM廳 等特別廳
    // 「《哥吉拉 -0.0》黑白版」「【親子限定場】《憤怒鳥玩電影3：全家總動員》」：書名號裡是片名，前後是場次說明
    const [, head, name, tail] = String(m.movie_group_name).trim().match(/^(?:【([^】]+)】)?\s*《([^》]+)》\s*(.*)$/) || [null, '', String(m.movie_group_name).trim(), ''];
    if (tail) labels.push(tail);
    if (head && !labels.some(x => /場$/.test(x))) labels.push(head);
    // movie_show_time 是實際時間；凌晨場照開眼的習慣算前一天
    let [d, t] = st.movie_show_time.split(' ');
    if (+t.slice(0, 2) < 5) d = addDays(d, -1);
    out.push({ title: name.trim(), d, time: t.slice(0, 5), labels, room, runtime: m.play_duration || null });
  }
  return out;
}

/* ===== iPhone 捷徑上傳到 Gist 的檔案（新光、秀泰）===== */
// 有的官網擋雲端主機，只好由手機的「捷徑」定時抓，存到 Gist（一個來源一個檔），這裡再讀回來。沒有檔案、資料太舊（手機沒跑）就丟錯，改用開眼。
const SKC_GIST = '42f24f5c44b10f1ea31b5e77d6183908';
// 內容讀原始檔；GitHub 的 API 只用來看更新時間：它匿名一小時只能問 60 次，而且跟同一個網址的其他人共用，偶爾會被擋（HTTP 403），
// 被擋時就靠頁面上的日期判斷新舊。兩邊都讀不到才算失敗。（排程內建的 GITHUB_TOKEN 不能讀 Gist，帶了也沒用）
const SKC_RAW = `https://gist.githubusercontent.com/cchiouyu/${SKC_GIST}/raw/`;
async function skcGet(url, as) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    return r.ok ? [await r[as]()] : [null, `HTTP ${r.status}`];
  } catch { return [null, '連線失敗']; }
}
let gistP = null;   // API 每個檔共用同一次
export async function gistFile(fileName, who) {
  const [[raw, rawErr], [gist, apiErr]] = await Promise.all([skcGet(SKC_RAW + fileName, 'text'), gistP ||= skcGet(`https://api.github.com/gists/${SKC_GIST}`, 'json')]);
  const file = gist?.files?.[fileName];
  if (gist && !file) throw new Error(`${who} Gist 沒有 ${fileName}（手機捷徑還沒設定）`);
  const ageH = gist ? (Date.now() - Date.parse(gist.updated_at)) / 3600e3 : 0;
  if (ageH > 30) throw new Error(`${who} Gist 已經 ${Math.round(ageH)} 小時沒更新（捷徑沒跑？）`);
  const content = raw ?? (file && !file.truncated ? file.content : null);
  if (content == null) throw new Error(`${who} Gist 讀不到（原始檔 ${rawErr}、API ${apiErr || '只給一部分'}）`);
  if (rawErr) console.log(`${who} ${fileName}：原始檔 ${rawErr}，改用 API 的內容`);
  if (apiErr) console.log(`${who} ${fileName}：API ${apiErr}，看不到更新時間，照內容的日期判斷新舊`);
  return content.trim();
}

/* ===== 新光 skcinemas.com ===== */
// 一間一個檔，內容是場次頁（cinemaId=1003 台中中港、1002 台南西門、1001 台北獅子林、1005 台北天母）的 Base64。
// name：場次頁上目前選中的影城要符合這個名稱，避免手機抓錯間
const skcinemas = (fileName, name) => async () => {
  const html = Buffer.from(await gistFile(fileName, '新光'), 'base64').toString('utf8');
  const active = html.match(/movie-selected active"><\/div>[\s\S]*?<strong>([^<]+)<\/strong>/)?.[1]?.trim();
  if (!active) throw new Error('新光：Gist 內容不是場次頁');
  if (!name.test(active)) throw new Error(`新光：${fileName} 裡是「${active}」，影城不對`);
  const out = [];
  const blocks = html.split(/<h3 class="[^"]*">/).slice(1);
  if (!blocks.length) throw new Error('新光：找不到電影');
  for (const b of blocks) {
    let title = text(b.slice(0, b.indexOf('</h3>'))).replace(/_/g, ' ');
    if (!title) continue;
    for (const part of b.split(/class="me-2 mt-4">/).slice(1)) {
      const dm = part.match(/<strong>\s*(\d{1,2})-(\d{1,2})\s*\(/);
      if (!dm) continue;
      const d = inferDate(+dm[1], +dm[2]);
      const labels = [...part.matchAll(/class="badge[^"]*">([^<]+)</g)].map(m => m[1].trim())
        .filter(x => x && !/^數位版?$/.test(x)).map(langLabel);
      for (const m of part.matchAll(/<button[\s\S]*?<strong>\s*(\d{1,2}):(\d{2})\s*<\/strong>/g)) {
        out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels: [...labels], room: null, runtime: null });
      }
    }
  }
  // Gist 的更新時間是三個檔共用的：另外看頁面上最早的日期，早於昨天就是這一間沒有更新到
  const first = out.map(x => x.d).sort()[0];
  const yesterday = new Date(Date.now() + (8 - 24) * 3600e3).toISOString().slice(0, 10);
  if (first && first < yesterday) throw new Error(`新光：${fileName} 是 ${first} 的舊資料`);
  return out;
};

/* ===== 國賓 ambassador.com.tw ===== */
// 一間影城一天一頁，有廳號，約公布到下週。版本寫在「(金鑽貴賓廳‧數位‧英文版)片名」，片名前面可能再有「（特別場）」「（INFINITY VISION）」
// 注意：國賓的網站同時收到兩個以上的請求時，會把不同影城的場次混進同一頁，所以一定要一頁一頁抓。
// 別人剛好同時在看也可能混到，因此用廳名＋座位數檢查：出現不是這間的廳就重抓，連續兩次一樣才採用。
const AMB = {
  '84b87b82-b936-4a39-b91f-e88328d33b4e': '國賓大戲院',
  '453b2966-f7c2-44a9-b2eb-687493855d0e': '台北長春國賓影城',
  '3301d822-b385-4aa8-a9eb-aa59d58e95c9': '新莊晶冠國賓影城',
  '9383c5fa-b4f3-4ba8-ba7a-c25c7df95fd0': '林口昕境國賓影城',
  '1e42d235-c3cf-4f75-a382-af60f67a4aad': '淡水禮萊國賓影城',
};
const AMB_TOKEN = { 數位: null, ATMOS: '杜比ATMOS廳' };
const AMB_LANG = { 中文版: '國語版', 英文版: '英語版', 日文版: '日語版' };   // 跟威秀、開眼同樣的寫法
const ambUrl = (id, d) => `https://www.ambassador.com.tw/home/Showtime?ID=${id}&DT=${d.replace(/-/g, '/')}`;
function ambParse(html, d) {
  const out = [];
  for (const b of html.split(/<div class=['"]showtime-item['"]>/).slice(1)) {
    const runtime = String(b.match(/time_s@2x[^>]*>\s*([^<]+)/)?.[1] || '').match(/(\d+)時(\d+)分/);
    for (const g of b.split(/<p class=['"]tag-seat['"]>/).slice(1)) {
      let title = text(g.slice(0, g.indexOf('</p>')));
      const labels = [];
      let lang = null;
      const pre = title.match(/^\(([^)]*)\)/);
      if (pre) {
        title = title.slice(pre[0].length).trim();
        for (const tok of pre[1].split(/[‧·・•]/).map(x => x.trim()).filter(Boolean)) {
          if (tok in AMB_TOKEN) { if (AMB_TOKEN[tok]) labels.push(AMB_TOKEN[tok]); }
          else if (/版$/.test(tok)) lang = AMB_LANG[tok] || tok;
          else labels.push(tok);
        }
      }
      for (let m; (m = title.match(/^（([^（）]+)）\s*/)) && title.length > m[0].length;) { labels.push(m[1]); title = title.slice(m[0].length); }
      for (const m of g.matchAll(/<h6>\s*(\d{1,2}):(\d{2})\s*<\/h6>\s*<p>\s*<span class=['"]float-left info['"]>([^<]*)/g)) {
        const hall = text(m[3]), room = hall.match(/^\S+?廳/)?.[0] || null;
        out.push({ title, d, time: `${pad(m[1])}:${m[2]}`, labels, lang, room, hall, runtime: runtime ? +runtime[1] * 60 + +runtime[2] : null });
      }
    }
  }
  return out;
}
async function ambTheater(id) {
  const first = await fetchText(ambUrl(id, todayTW()));
  if (!first.includes(AMB[id])) throw new Error('國賓：不是場次頁');
  const dates = [...new Set([...first.matchAll(new RegExp(`ID=${id}&(?:amp;)?DT=(\\d{4})/(\\d{2})/(\\d{2})['"]>`, 'g'))].map(m => `${m[1]}-${m[2]}-${m[3]}`))]
    .filter(d => d >= todayTW()).sort().slice(0, 14);
  if (!dates.length) throw new Error('國賓：找不到日期');
  const load = async d => ambParse(await fetchText(ambUrl(id, d)), d);
  const pages = new Map();
  for (const d of dates) pages.set(d, await load(d));
  // 每個廳名最常見的座位數＝這間真正的廳
  const seen = {};
  for (const list of pages.values()) for (const h of new Set(list.map(x => x.hall))) seen[h] = (seen[h] || 0) + 1;
  const best = {};
  for (const [h, n] of Object.entries(seen)) { const r = h.split(' ')[0]; best[r] = Math.max(best[r] || 0, n); }
  const odd = list => !list.length || list.some(x => seen[x.hall] === undefined || seen[x.hall] < best[x.hall.split(' ')[0]] || seen[x.hall] === 1);
  for (const [d, list] of pages) {
    if (!odd(list)) continue;
    let cur = list, ok = false;
    for (let i = 0; i < 3 && !ok; i++) {
      const again = await load(d);
      ok = JSON.stringify(again) === JSON.stringify(cur);
      cur = again;
      if (!ok && !odd(again)) ok = true;
    }
    if (ok) pages.set(d, cur);
    else { pages.set(d, []); console.warn(`  國賓 ${AMB[id]} ${d}：幾次抓到的都不一樣，這天先不用官網的`); }
  }
  return [...pages.values()].flat();
}
// 五間排隊抓（約兩分鐘），主程式一開始就先啟動，跟開眼同時進行
let ambP = null;
export const ambStart = () => (ambP ||= (async () => {
  const got = new Map();
  for (const id of Object.keys(AMB)) {
    try { got.set(id, await ambTheater(id)); } catch (e) { got.set(id, e); }
  }
  return got;
})());
const ambassador = id => async () => {
  const got = await ambStart();
  if (!got.has(id)) got.set(id, await ambTheater(id));      // 上次失敗的重試
  const list = got.get(id);
  if (list instanceof Error) { got.delete(id); throw list; }
  // 同一部片有不同語言版本時才標語言（五間一起看：這間只放英語版、別間有國語版也要標）
  const key = t => t.replace(/[（(][^（）()]*[）)]\s*$/, '').replace(/\s+/g, '');
  const langs = {};
  for (const l of got.values()) if (Array.isArray(l)) for (const x of l) (langs[key(x.title)] ||= new Set()).add(x.lang);
  return list.map(({ lang, hall, ...x }) => ({ ...x, labels: lang && langs[key(x.title)].size > 1 ? [...x.labels, lang] : [...x.labels] }));
};

/* ===== 美麗華 miramarcinemas.tw ===== */
// 一頁列出每部片每天每個廳的時間（一般場次、特別場各一頁）；「Dolby Cinema INFINITY VISION 2D」是廳別，「中文(CHI)」是語言
export async function miramar() {
  const out = [];
  for (const kind of ['standard', 'group']) {
    const html = await fetchText('https://www.miramarcinemas.tw/Timetable/Index?cinema=' + kind);
    const blocks = html.split(/class="timetable_list row"/).slice(1);
    if (!blocks.length && kind === 'standard') throw new Error('美麗華：找不到電影');
    for (const b of blocks) {
      // 「沙丘：第三部_特別場2」「神隱少女 25周年紀念_聖誕特別場」：底線後面是場次說明
      const [title, ...notes] = text(b.match(/class="title">([^<]*)/)?.[1] || '').split('_').map(x => x.trim()).filter(Boolean);
      if (!title) continue;
      const runtime = runtimeOf(b.match(/片長[:：]\s*([^<]*)/)?.[1] || '');
      const extra = notes.flatMap(x => x.split(/\s+/)).map(x => x.replace(/\d+$/, ''));
      const list = [];
      for (const part of b.split(/<div class="block [0-9a-f-]{36}/).slice(1)) {
        const dm = part.match(/^\s*(\d{1,2})月(\d{1,2})日/);
        if (!dm) continue;
        const room = text(part.match(/class="room">([\s\S]*?)<\/div>/)?.[1].replace(/<i[\s\S]*?<\/i>/, '') || '');
        const labels = [];
        let lang = null;
        if (/IMAX/i.test(room)) labels.push('IMAX');
        if (/Dolby ?Cinema/i.test(room)) labels.push('Dolby Cinema');
        if (/INFINITY ?VISION/i.test(room)) labels.push('INFINITY VISION');
        if (/3D/.test(room)) labels.push('3D');
        const lm = room.match(/(中|英|日|韓|法)文\(/);
        if (lm) lang = { 中: '國語版', 英: '英語版', 日: '日語版', 韓: '韓語版', 法: '法語版' }[lm[1]];
        for (const m of part.matchAll(/class="booking_time[^"]*"[^>]*>\s*(\d{1,2}):(\d{2})/g)) {
          // 凌晨場官網列在前一晚那天，跟開眼一樣
          list.push({ title, d: inferDate(+dm[1], +dm[2]), time: `${pad(m[1])}:${m[2]}`, labels: [...extra, ...labels], lang, room: null, runtime });
        }
      }
      const langs = new Set(list.map(x => x.lang));
      for (const { lang, ...x } of list) out.push({ ...x, labels: lang && langs.size > 1 ? [...x.labels, lang] : x.labels });
    }
  }
  return out;
}

/* ===== 喜樂時代 centuryasia.com.tw（南港、永和；西門今日店還沒加入新網站）===== */
// 影片清單（一次）附每部片第一天的場次，其他天要一部片一天問一次。
// 所以今明兩天每次都問，之後的日期約 6 小時才問一次，中間沿用上次的（farAt 記上次問的時間）。
// 官網會先列出還沒公布的日期：排片最多的幾部都沒有場次，就當那天還沒公布，不再問其他片
const century = sid => async ({ old } = {}) => {
  const API = 'https://www.centuryasia.com.tw/Movie/';
  const get = async path => {
    const j = JSON.parse(await fetchText(API + path, 200));
    if (typeof j?.status !== 'boolean') throw new Error('喜樂時代：格式不同');
    return j.Data || [];
  };
  const movies = await get(`GetMovieList/${sid}`);
  if (!movies.length) throw new Error('喜樂時代：找不到電影');
  const out = [];
  const add = (m, groups) => {
    let n = 0;
    const [, note, title] = String(m.cname).trim().match(/^(\S*(?:特別場|搶先場|首映場))\s+(.+)$/) || [null, null, String(m.cname).trim()];
    for (const g of groups || []) for (const s of g.subtimedata || []) {
      const t = String(s.時間).match(/^(\d{1,2}):(\d{2})$/);
      if (!t || !/^\d{4}-\d\d-\d\d$/.test(s.showdate)) continue;
      const [dim, lang] = String(s.SubName2 || '').split('/');
      const room = String(s.hallname || '').match(/^\s*(\S+?廳)/)?.[1] || null;
      out.push({ title, d: s.showdate, time: `${pad(t[1])}:${t[2]}`, labels: [...(note ? [note] : []), ...(dim && !/^2D$/i.test(dim) ? [/^DTS$/i.test(dim) ? 'DTS版' : dim] : [])], lang: lang ? lang.trim() + '版' : null, room, runtime: +m.ShowTimes || null });
      n++;
    }
    return n;
  };
  for (const m of movies) m.n = add(m, m.timedata);
  movies.sort((a, b) => b.n - a.n);
  const near = addDays(todayTW(), 1);
  const far = !old?.farAt || Date.now() - Date.parse(old.farAt) > 5.5 * 3600e3;
  const jobs = {};
  for (const m of movies) {
    const first = m.timedata?.[0]?.subtimedata?.[0]?.showdate;
    for (const x of m.datedata || []) if (x.date !== first && (far || x.date <= near)) (jobs[x.date] ||= []).push(m);
  }
  for (const [d, list] of Object.entries(jobs).sort()) {
    const ask = async m => add(m, await get(`GetMovieAlltime/${sid}/${m.programid}/${d}`));
    let got = 0;
    for (const m of list.splice(0, 4)) got += await ask(m);
    if (!got) continue;
    await Promise.all([0, 1, 2].map(async () => { for (let m; (m = list.shift());) await ask(m); }));
  }
  const langs = {}, key = t => t.replace(/\s*彩蛋版$/, '');
  for (const x of out) (langs[key(x.title)] ||= new Set()).add(x.lang);
  const res = out.filter(x => far || x.d <= near).map(({ lang, ...x }) => ({ ...x, labels: lang && langs[key(x.title)].size > 1 ? [...x.labels, lang] : x.labels }));
  res.far = far;      // false＝這次只問了今明兩天，之後的日期由主程式沿用上次的
  return res;
};

// 影城名稱（開眼上的）→ 來源
export const OFFICIAL = {
  '日日新影城': { name: '日日新官網', fn: srm, site: 'https://srm.com.tw/product.php?_path=product_showtimes' },
  '親親戲院': { name: '親親官網', fn: ccmovie, site: 'https://www.ccmovie.com.tw/product.php?_path=product_showtimes' },
  '時代數位3D影城': { name: '時代官網', fn: times, site: 'https://www.timescinema.com.tw/times.php' },
  '台中大遠百威秀影城': { name: '威秀官網', fn: vieshow(['TZ']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台中老虎城威秀': { name: '威秀官網', fn: vieshow(['TT01', 'TT02']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台中iFG遠雄廣場威秀影城': { name: '威秀官網', fn: vieshow(['MM']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台中豐原in89豪華影城': { name: 'in89官網', fn: in89, site: 'https://www.in89cinemax.com/film_list.aspx?TheaterId=15' },
  '台中新光影城': { name: '新光官網（手機捷徑）', fn: skcinemas('skcinemas.html', /台中/), site: 'https://www.skcinemas.com/Sessions/Sessions?cinemaId=1003' },
  '台南新光影城': { name: '新光官網（手機捷徑）', fn: skcinemas('tainan.html', /台南/), site: 'https://www.skcinemas.com/Sessions/Sessions?cinemaId=1002' },
  '台北新光影城': { name: '新光官網（手機捷徑）', fn: skcinemas('taipei.html', /獅子林|台北新光/), site: 'https://www.skcinemas.com/Sessions/Sessions?cinemaId=1001' },
  '台北天母新光影城': { name: '新光官網（手機捷徑）', fn: skcinemas('tianmu.html', /天母/), site: 'https://www.skcinemas.com/Sessions/Sessions?cinemaId=1005' },
  '王牌映画影城': { name: '王牌官網', fn: ace, site: 'https://www.acecinema.com.tw/movie/all' },
  '美麗華大直': { name: '美麗華官網', fn: miramar, keepAtmoviesLabels: true, site: 'https://www.miramarcinemas.tw/Timetable/Index?cinema=standard' },
  '喜樂時代影城': { name: '喜樂時代官網', fn: century('Nangang'), keepAtmoviesLabels: true, site: 'https://www.centuryasia.com.tw/book.html?sid=Nangang' },
  '永和喜樂時代影城': { name: '喜樂時代官網', fn: century('Beyond'), keepAtmoviesLabels: true, site: 'https://www.centuryasia.com.tw/book.html?sid=Beyond' },
  // 國賓（台北、新北）：編號來自國賓官網的影城選單
  '國賓戲院': { name: '國賓官網', fn: ambassador('84b87b82-b936-4a39-b91f-e88328d33b4e'), start: ambStart, keepAtmoviesLabels: true, site: 'https://www.ambassador.com.tw/home/Showtime?ID=84b87b82-b936-4a39-b91f-e88328d33b4e' },
  '國賓長春影城': { name: '國賓官網', fn: ambassador('453b2966-f7c2-44a9-b2eb-687493855d0e'), start: ambStart, keepAtmoviesLabels: true, site: 'https://www.ambassador.com.tw/home/Showtime?ID=453b2966-f7c2-44a9-b2eb-687493855d0e' },
  '國賓新莊晶冠廣場影城': { name: '國賓官網', fn: ambassador('3301d822-b385-4aa8-a9eb-aa59d58e95c9'), start: ambStart, keepAtmoviesLabels: true, site: 'https://www.ambassador.com.tw/home/Showtime?ID=3301d822-b385-4aa8-a9eb-aa59d58e95c9' },
  '國賓林口昕境廣場': { name: '國賓官網', fn: ambassador('9383c5fa-b4f3-4ba8-ba7a-c25c7df95fd0'), start: ambStart, keepAtmoviesLabels: true, site: 'https://www.ambassador.com.tw/home/Showtime?ID=9383c5fa-b4f3-4ba8-ba7a-c25c7df95fd0' },
  '國賓影城淡水禮萊廣場': { name: '國賓官網', fn: ambassador('1e42d235-c3cf-4f75-a382-af60f67a4aad'), start: ambStart, keepAtmoviesLabels: true, site: 'https://www.ambassador.com.tw/home/Showtime?ID=1e42d235-c3cf-4f75-a382-af60f67a4aad' },
  // 台北（含新北）、台南的威秀：代碼來自威秀官網場次頁的影城選單
  '台北信義威秀': { name: '威秀官網', fn: vieshow(['TP']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  'MUVIE CINEMAS台北松仁威秀': { name: '威秀官網', fn: vieshow(['MU', 'MUC']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台北南港LaLaport威秀影城': { name: '威秀官網', fn: vieshow(['NL']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台北京站威秀': { name: '威秀官網', fn: vieshow(['QS']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台北西門威秀影城': { name: '威秀官網', fn: vieshow(['TX']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '板橋大遠百威秀影城': { name: '威秀官網', fn: vieshow(['BQ']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '林口三井OUTLET威秀影城': { name: '威秀官網', fn: vieshow(['LK']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '中和環球威秀影城': { name: '威秀官網', fn: vieshow(['GM']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '新店裕隆城威秀影城': { name: '威秀官網', fn: vieshow(['HU']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台南大遠百威秀影城': { name: '威秀官網', fn: vieshow(['TN']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台南南紡威秀影城': { name: '威秀官網', fn: vieshow(['NF', 'NFGC']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
  '台南FOCUS威秀影城': { name: '威秀官網', fn: vieshow(['FC']), site: 'https://www.vscinemas.com.tw/ShowTimes/' },
};
