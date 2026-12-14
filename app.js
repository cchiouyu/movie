'use strict';

/* ===== 設定 ===== */
const TMDB = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const LS = {
  key: 'movie.tmdbKey',
  favs: 'movie.favs',
  cinemas: 'movie.cinemas',
};

// 預設影城：只放官網首頁，場次請在官網上選影城查詢。可在「影城」分頁增刪。
const DEFAULT_CINEMAS = [
  { id: 'vs', name: '威秀影城', url: 'https://www.vscinemas.com.tw/' },
  { id: 'showtimes', name: '秀泰影城', url: 'https://www.showtimes.com.tw/' },
  { id: 'ambassador', name: '國賓影城', url: 'https://www.ambassador.com.tw/' },
  { id: 'miramar', name: '美麗華影城', url: 'https://www.miramarcinemas.tw/' },
  { id: 'sk', name: '新光影城', url: 'https://www.skcinemas.com/' },
  { id: 'century', name: '喜樂時代影城', url: 'https://www.centuryasia.com.tw/' },
];

const TAB_TITLES = { now: '上映中', upcoming: '即將上映', search: '搜尋', favs: '收藏', showtimes: '台中場次' };

const state = {
  tab: 'now',
  lists: {
    now: newList(),
    upcoming: newList(),
    search: newList(),
  },
  query: '',
  detailId: null,
};
function newList() { return { page: 0, totalPages: 1, items: [], loading: false, error: null }; }

/* ===== 工具 ===== */
const $ = (s, el = document) => el.querySelector(s);
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function save(key, v) { localStorage.setItem(key, JSON.stringify(v)); }
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtDate(s) {
  if (!s) return '日期未定';
  const [y, m, d] = s.split('-');
  return `${y}/${+m}/${+d}`;
}
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}
function safeUrl(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; }
}

/* ===== TMDB ===== */
function getKey() { return (localStorage.getItem(LS.key) || '').trim(); }

async function tmdb(path, params = {}) {
  const key = getKey();
  if (!key) throw new Error('NO_KEY');
  const url = new URL(TMDB + path);
  for (const [k, v] of Object.entries({ language: 'zh-TW', ...params })) {
    if (v != null && v !== '') url.searchParams.set(k, v);
  }
  const headers = { accept: 'application/json' };
  // 支援兩種金鑰：v4「讀取存取權杖」(eyJ 開頭) 或 v3「API 金鑰」
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  else url.searchParams.set('api_key', key);

  let res;
  try { res = await fetch(url, { headers }); }
  catch { throw new Error('NETWORK'); }
  if (res.status === 401) throw new Error('BAD_KEY');
  if (!res.ok) throw new Error('HTTP_' + res.status);
  return res.json();
}

function errText(e) {
  switch (e.message) {
    case 'NO_KEY': return '尚未設定 TMDB 金鑰';
    case 'BAD_KEY': return 'TMDB 金鑰無效，請到設定檢查';
    case 'NETWORK': return '網路連線失敗，請稍後再試';
    default: return '載入失敗（' + e.message + '）';
  }
}

/* ===== 收藏 ===== */
function getFavs() { return load(LS.favs, []); }
function isFav(id) { return getFavs().some(m => m.id === id); }
function toggleFav(m) {
  let favs = getFavs();
  if (favs.some(f => f.id === m.id)) {
    favs = favs.filter(f => f.id !== m.id);
    toast('已移除收藏');
  } else {
    favs.unshift({ id: m.id, title: m.title, poster_path: m.poster_path, release_date: m.release_date, vote_average: m.vote_average });
    toast('已加入收藏');
  }
  save(LS.favs, favs);
  return favs.some(f => f.id === m.id);
}

/* ===== 影城 ===== */
function getCinemas() {
  const c = load(LS.cinemas, null);
  return Array.isArray(c) ? c : DEFAULT_CINEMAS.map(x => ({ ...x, fav: false }));
}
function setCinemas(c) { save(LS.cinemas, c); }

/* ===== 畫面：卡片 ===== */
function cardHTML(m) {
  const poster = m.poster_path
    ? `<img loading="lazy" src="${IMG}w342${esc(m.poster_path)}" alt="">`
    : `<div class="noimg">${esc(m.title)}</div>`;
  const score = m.vote_average ? `<span class="badge">★ ${m.vote_average.toFixed(1)}</span>` : '';
  return `<button class="card" data-id="${m.id}">
    <div class="poster">${poster}${score}</div>
    <div class="name">${esc(m.title)}</div>
    <div class="meta">${fmtDate(m.release_date)}</div>
  </button>`;
}

function noKeyHTML() {
  return `<div class="notice">
    <h2>🎬 開始使用</h2>
    <p>電影資料來自 TMDB（The Movie Database）。請先到 TMDB 免費註冊並申請 API 金鑰，然後貼到設定裡。金鑰只會存在這支手機上。</p>
    <button class="btn" data-action="open-settings">前往設定</button>
  </div>`;
}

/* ===== 畫面：列表分頁 ===== */
async function loadList(name, reset = false) {
  const L = state.lists[name];
  if (L.loading) return;
  if (reset) Object.assign(L, newList());
  if (L.page >= L.totalPages) return;
  L.loading = true; L.error = null;
  render();
  try {
    const page = L.page + 1;
    let data;
    if (name === 'now') data = await tmdb('/movie/now_playing', { region: 'TW', page });
    else if (name === 'upcoming') data = await tmdb('/movie/upcoming', { region: 'TW', page });
    else data = await tmdb('/search/movie', { query: state.query, region: 'TW', page, include_adult: 'false' });
    // 搜尋時若使用者已經改了關鍵字，丟掉舊結果
    if (name === 'search' && data && L !== state.lists.search) return;
    const seen = new Set(L.items.map(m => m.id));
    L.items.push(...(data.results || []).filter(m => !seen.has(m.id)));
    L.page = page;
    L.totalPages = Math.min(data.total_pages || 1, 20);
  } catch (e) {
    L.error = e;
  } finally {
    L.loading = false;
    render();
  }
}

function listFooter(L, name) {
  if (L.loading) return '<div class="spinner"></div>';
  if (L.error) return `<div class="empty">${esc(errText(L.error))}<br><br><button class="btn secondary" data-action="retry" data-list="${name}">重試</button></div>`;
  if (L.page < L.totalPages && L.items.length) return `<button class="more-btn" data-action="more" data-list="${name}">載入更多</button>`;
  return '';
}

function renderNow() {
  if (!getKey()) return noKeyHTML();
  const L = state.lists.now;
  if (!L.page && !L.loading && !L.error) { loadList('now'); return '<div class="spinner"></div>'; }
  if (L.page && !L.items.length) return '<div class="empty"><div class="big">🍿</div>目前沒有上映中的電影資料</div>';
  return `<div class="grid">${L.items.map(cardHTML).join('')}</div>${listFooter(L, 'now')}`;
}

function renderUpcoming() {
  if (!getKey()) return noKeyHTML();
  const L = state.lists.upcoming;
  if (!L.page && !L.loading && !L.error) { loadList('upcoming'); return '<div class="spinner"></div>'; }
  // TMDB 的「即將上映」可能夾帶已上映的片，只留今天以後的，依上映日排序並按月份分組
  const t = today();
  const items = L.items.filter(m => m.release_date && m.release_date >= t)
    .sort((a, b) => a.release_date.localeCompare(b.release_date));
  let html = '';
  if (!items.length && !L.loading && L.page >= L.totalPages) {
    html = '<div class="empty"><div class="big">📅</div>目前沒有即將上映的電影資料</div>';
  }
  let month = '';
  let group = [];
  const flush = () => { if (group.length) html += `<div class="grid">${group.join('')}</div>`; group = []; };
  for (const m of items) {
    const [y, mo] = m.release_date.split('-');
    const key = `${y} 年 ${+mo} 月`;
    if (key !== month) { flush(); month = key; html += `<div class="month-label">${key}</div>`; }
    group.push(cardHTML(m));
  }
  flush();
  return html + listFooter(L, 'upcoming');
}

function renderSearch() {
  const L = state.lists.search;
  let body = '';
  if (!getKey()) body = noKeyHTML();
  else if (!state.query) body = '<div class="empty"><div class="big">🔍</div>輸入片名搜尋電影<br>中文、英文都可以</div>';
  else if (L.page && !L.items.length && !L.loading) body = `<div class="empty">找不到「${esc(state.query)}」相關的電影</div>`;
  else body = `<div class="grid">${L.items.map(cardHTML).join('')}</div>${listFooter(L, 'search')}`;
  return `<div class="searchbox">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input id="q" type="search" enterkeyhint="search" placeholder="搜尋片名" value="${esc(state.query)}" autocomplete="off">
    </div><div id="search-results">${body}</div>`;
}

function renderFavs() {
  const favs = getFavs();
  if (!favs.length) return '<div class="empty"><div class="big">♡</div>還沒有收藏的電影<br>在電影頁按右上角的愛心就能收藏</div>';
  return `<div class="grid">${favs.map(cardHTML).join('')}</div>`;
}

function renderCinemas() {
  const list = getCinemas();
  const rows = list.map((c, i) => `<div class="row">
      <button class="star ${c.fav ? 'on' : ''}" data-action="star-cinema" data-i="${i}" aria-label="常去">${c.fav ? '★' : '☆'}</button>
      <div class="grow"><div class="t">${esc(c.name)}</div><div class="s">${esc(c.url)}</div></div>
      <a class="go" href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener">開啟</a>
      <button class="del" data-action="del-cinema" data-i="${i}" aria-label="刪除">刪除</button>
    </div>`).join('');
  return `<div class="section-label">影城官網連結</div>
    <p class="hint" style="margin:0 4px 8px">按 ☆ 設為常去影城，電影頁的「查場次」會優先列出它們。也可以加入你常去分店的場次頁網址。</p>
    <div class="list">${rows || '<div class="row"><div class="grow s">沒有影城</div></div>'}</div>
    <div class="section-label">新增影城</div>
    <form class="form" id="add-cinema">
      <input class="input" name="name" placeholder="名稱，例如：威秀 信義" required maxlength="40">
      <input class="input" name="url" type="url" placeholder="網址，例如：https://..." required>
      <button class="btn block" type="submit">新增</button>
    </form>
    <div style="text-align:center;margin-top:18px"><button class="btn danger" data-action="reset-cinemas">還原預設影城</button></div>`;
}

function refreshCinemas() {
  const box = $('#cinema-mgr');
  if (box) box.innerHTML = renderCinemas();
}

function render() {
  $('#title').textContent = TAB_TITLES[state.tab];
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  const view = $('#view');
  // 有輸入框的分頁：輸入框已存在時只更新結果，避免打字時鍵盤被收起
  const withInput = {
    search: [renderSearch, '#q', '#search-results'],
    showtimes: [renderShowtimesTab, '#st-q', '#st-results'],
  }[state.tab];
  if (withInput) {
    const [fn, inputSel, resultSel] = withInput;
    const html = fn();
    if ($(inputSel, view) && $(resultSel, view)) {
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      if ($(resultSel, tmp)) {
        $(resultSel, view).replaceWith($(resultSel, tmp));
        const head = $('#st-head', tmp);
        if (head && $('#st-head', view)) $('#st-head', view).replaceWith(head);
        return;
      }
    }
    view.innerHTML = html;
    return;
  }
  const fn = { now: renderNow, upcoming: renderUpcoming, favs: renderFavs }[state.tab];
  view.innerHTML = fn();
}

function switchTab(tab) {
  if (state.tab === tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  state.tab = tab;
  window.scrollTo(0, 0);
  render();
}

/* ===== 詳細頁 ===== */
async function openDetail(id, push = true) {
  state.detailId = id;
  const el = $('#detail');
  el.hidden = false;
  el.scrollTop = 0;
  document.body.style.overflow = 'hidden';
  if (push) history.pushState({ detail: id }, '');
  el.innerHTML = `${sheetBar('')}<div class="spinner" style="margin-top:120px"></div>`;
  try {
    const d = await tmdb(`/movie/${id}`, {
      append_to_response: 'credits,videos,release_dates',
      include_video_language: 'zh,en,null',
    });
    if (!d.overview) {
      try { const en = await tmdb(`/movie/${id}`, { language: 'en-US' }); d.overview = en.overview; d.overviewEn = true; } catch {}
    }
    if (state.detailId !== id) return;
    el.innerHTML = detailHTML(d);
    el._movie = d;
  } catch (e) {
    if (state.detailId !== id) return;
    el.innerHTML = `${sheetBar('')}<div class="empty" style="margin-top:80px">${esc(errText(e))}</div>`;
  }
}

function closeDetail() {
  state.detailId = null;
  const el = $('#detail');
  el.hidden = true;
  el.innerHTML = '';
  if ($('#st-sheet').hidden) document.body.style.overflow = '';
  if (state.tab === 'favs') render();
}

function sheetBar(extra) {
  return `<div class="sheet-bar safe-top">
    <button class="round-btn" data-action="close-detail" aria-label="返回">‹</button>${extra}</div>`;
}

function detailHTML(d) {
  const tw = (d.release_dates?.results || []).find(r => r.iso_3166_1 === 'TW');
  const cert = tw?.release_dates?.find(x => x.certification)?.certification || '';
  const twRelease = tw?.release_dates?.find(x => x.type === 3)?.release_date?.slice(0, 10) || d.release_date;
  const videos = (d.videos?.results || []).filter(v => v.site === 'YouTube');
  const trailer = videos.find(v => v.type === 'Trailer' && v.iso_639_1 === 'zh')
    || videos.find(v => v.type === 'Trailer') || videos[0];
  const cast = (d.credits?.cast || []).slice(0, 15);
  const directors = (d.credits?.crew || []).filter(c => c.job === 'Director').map(c => c.name);
  const runtime = d.runtime ? `${Math.floor(d.runtime / 60) ? Math.floor(d.runtime / 60) + ' 小時 ' : ''}${d.runtime % 60} 分` : '';
  const fav = isFav(d.id);

  const cinemas = getCinemas();
  const starred = cinemas.filter(c => c.fav);
  const showCinemas = starred.length ? starred : cinemas;
  const google = 'https://www.google.com/search?q=' + encodeURIComponent(`${d.title} 電影 場次 時刻表`);
  const stFilm = matchShowtimeFilm(d);
  const stCount = stFilm ? upcomingShows(stFilm.id).length : 0;
  const stRow = !ST.data
    ? `<div class="row"><div class="grow"><div class="t">台中場次</div><div class="s">${ST.loading ? '場次資料載入中…' : '場次資料無法載入'}</div></div></div>`
    : stFilm
      ? `<button class="row st-link" data-action="open-st" data-film="${esc(stFilm.id)}">
          <div class="grow"><div class="t">🕒 台中全部場次</div><div class="s">${stCount ? `接下來還有 ${stCount} 場，依時間排列` : '今天的場次都已開演'}</div></div><span>›</span></button>`
      : `<div class="row"><div class="grow"><div class="t" style="color:var(--sub)">台中場次</div><div class="s">目前台中沒有這部片的場次</div></div></div>`;

  const meta = [
    twRelease ? `<span>${fmtDate(twRelease)}</span>` : '',
    runtime ? `<span>${runtime}</span>` : '',
    cert ? `<span class="pill">${esc(cert)}</span>` : '',
    d.vote_average ? `<span class="score">★ ${d.vote_average.toFixed(1)}</span>` : '',
  ].filter(Boolean).join('');

  return `${sheetBar(`<button class="round-btn ${fav ? 'fav-on' : ''}" data-action="fav" aria-label="收藏">${fav ? '♥' : '♡'}</button>`)}
    <div class="backdrop" style="${d.backdrop_path ? `background-image:url('${IMG}w780${esc(d.backdrop_path)}')` : ''}"></div>
    <div class="sheet-body">
      <div class="d-head">
        <div class="poster">${d.poster_path ? `<img src="${IMG}w342${esc(d.poster_path)}" alt="">` : `<div class="noimg">無海報</div>`}</div>
        <div class="info">
          <h2 class="d-title">${esc(d.title)}</h2>
          ${d.original_title && d.original_title !== d.title ? `<div class="d-orig">${esc(d.original_title)}</div>` : ''}
          <div class="d-meta">${meta}</div>
        </div>
      </div>
      ${d.genres?.length ? `<div class="genres">${d.genres.map(g => `<span>${esc(g.name)}</span>`).join('')}</div>` : ''}
      <div class="actions">
        <a class="btn" href="#showtimes" data-action="scroll-showtimes">🎟 查場次</a>
        ${trailer ? `<a class="btn secondary" href="https://www.youtube.com/watch?v=${encodeURIComponent(trailer.key)}" target="_blank" rel="noopener">▶ 預告片</a>`
                  : `<span class="btn secondary" style="opacity:.4">沒有預告片</span>`}
      </div>

      <div class="h2">劇情簡介</div>
      <div class="overview">${d.overview ? esc(d.overview) : '暫無簡介'}</div>
      ${d.overviewEn ? '<p class="hint">（尚無中文簡介，顯示英文版本）</p>' : ''}
      ${directors.length ? `<p class="hint" style="font-size:13px;margin-top:12px">導演：${esc(directors.join('、'))}</p>` : ''}

      ${cast.length ? `<div class="h2">演員</div><div class="cast">${cast.map(c => `<div class="p">
          <div class="ph" style="${c.profile_path ? `background-image:url('${IMG}w185${esc(c.profile_path)}')` : ''}">${c.profile_path ? '' : '👤'}</div>
          <div class="n">${esc(c.name)}</div><div class="r">${esc(c.character || '')}</div></div>`).join('')}</div>` : ''}

      <div class="h2" id="showtimes">查場次</div>
      <div class="list">
        ${stRow}
        ${showCinemas.map(c => `<a class="row" href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener">
            <div class="grow"><div class="t" style="color:var(--text)">${c.fav ? '★ ' : ''}${esc(c.name)}</div><div class="s">到官網查詢場次</div></div><span>›</span></a>`).join('')}
        <a class="row" href="${google}" target="_blank" rel="noopener">
          <div class="grow"><div class="t" style="color:var(--text)">Google 搜尋場次</div><div class="s">${esc(d.title)} 場次 時刻表</div></div><span>›</span></a>
      </div>
      <p class="hint">${starred.length ? '只顯示常去影城的官網，可在設定裡調整。' : '在設定裡按 ☆ 設定常去影城，這裡就只會列出它們的官網。'}</p>

      <p class="credit">電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </div>`;
}

/* ===== 台中場次 ===== */
// 資料由 GitHub Actions 每兩小時從開眼電影網抓取，存成 data/taichung.json
const ST = {
  data: null, loading: false, error: null, fetchedAt: 0,
  date: null, query: '',
  filmId: null, ver: 'all', th: 'all', showStarted: false,
};
const WEEK = '日一二三四五六';

function showtimesUrls() {
  const urls = [];
  const h = location.hostname;
  // 放在 GitHub Pages 時優先讀 raw 檔，資料一更新就拿得到，不用等 Pages 重新部署
  if (h.endsWith('.github.io')) {
    const owner = h.split('.')[0];
    const repo = location.pathname.split('/')[1];
    if (repo) urls.push(`https://raw.githubusercontent.com/${owner}/${repo}/main/data/taichung.json`);
  }
  urls.push('data/taichung.json');
  return urls;
}

async function loadShowtimes(manual = false) {
  if (ST.loading) return;
  ST.loading = true; ST.error = null;
  if (state.tab === 'showtimes') render();
  try {
    let data = null, lastErr = null;
    for (const u of showtimesUrls()) {
      try {
        const res = await fetch(`${u}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP_' + res.status);
        data = await res.json();
        break;
      } catch (e) { lastErr = e; }
    }
    if (!data) throw lastErr || new Error('NETWORK');
    indexShowtimes(data);
    ST.data = data;
    ST.fetchedAt = Date.now();
    if (manual) toast('場次已更新');
  } catch (e) {
    ST.error = e;
    if (manual) toast('更新失敗，請稍後再試');
  } finally {
    ST.loading = false;
    render();
    if (!$('#st-sheet').hidden) renderStSheet();
    const det = $('#detail');
    if (!det.hidden && det._movie) { const y = det.scrollTop; det.innerHTML = detailHTML(det._movie); det.scrollTop = y; }
  }
}

function indexShowtimes(data) {
  data.filmById = Object.fromEntries(data.films.map(f => [f.id, f]));
  data.theaterById = Object.fromEntries(data.theaters.map(t => [t.id, t]));
  for (const s of data.shows) {
    const [y, m, d] = s.d.split('-').map(Number);
    const [hh, mm] = s.time.split(':').map(Number);
    // 開眼把凌晨場（00:00–04:59）列在前一天，實際是隔天凌晨
    s.start = new Date(y, m - 1, d + (hh < 5 ? 1 : 0), hh, mm).getTime();
  }
  data.shows.sort((a, b) => a.start - b.start);
  data.dates = [...new Set(data.shows.map(s => s.d))].sort();
}

// 某天有公布場次的影城數（秀泰官網會提早公布好幾天，其他影城通常只有今明兩天）
function coverageHint(d) {
  const n = new Set(ST.data.shows.filter(s => s.d === d).map(s => s.t)).size;
  const total = new Set(ST.data.shows.map(s => s.t)).size;
  return n < total ? `<p class="hint cover">這天目前只有 ${n} 間影城公布場次，其他影城通常前一天才會公布。</p>` : '';
}

function stDates() {
  const now = Date.now(), t = today();
  return ST.data.dates.filter(d => d >= t || ST.data.shows.some(s => s.d === d && s.start > now));
}
function dateLabel(d) {
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(y, m - 1, day);
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  const t2 = `${tmr.getFullYear()}-${String(tmr.getMonth() + 1).padStart(2, '0')}-${String(tmr.getDate()).padStart(2, '0')}`;
  const pre = d === today() ? '今天 ' : d === t2 ? '明天 ' : '';
  return `${pre}${m}/${day}（${WEEK[dt.getDay()]}）`;
}
function hhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function ensureDate(filmId) {
  const dates = stDates();
  if (filmId) {
    // 單部電影：如果目前日期這部片沒有還沒開演的場次，跳到下一個有場次的日期
    const now = Date.now();
    const has = d => ST.data.shows.some(s => s.f === filmId && s.d === d && s.start > now);
    if (!ST.date || !dates.includes(ST.date) || !has(ST.date)) ST.date = dates.find(has) || ST.date || dates[0];
  } else if (!ST.date || !dates.includes(ST.date)) {
    ST.date = dates[0] || null;
  }
}

// 版本標籤分類：特別廳（金色）、廳名（藍色）、語言、其他
const SPECIAL_RE = /IMAX|4DX|DVA|SCREEN ?X|巨幕|丹普|TITAN|LED|Gold ?Class|杜比|Dolby|ATMOS|MX4D|D-?BOX|頭等|VIP|Onyx|PREMIUM|BOOM|LUXE/i;
function verClass(v) {
  if (SPECIAL_RE.test(v)) return 'special';
  if (/廳$/.test(v)) return 'hall';
  if (/[語文]版$/.test(v)) return 'lang';
  return 'other';
}
const VER_RANK = { special: 0, hall: 1, lang: 2, other: 3 };
function tagsHTML(vs, emptyText = '') {
  if (!vs.length) return emptyText ? `<span class="tag plain">${emptyText}</span>` : '';
  return [...vs].sort((a, b) => VER_RANK[verClass(a)] - VER_RANK[verClass(b)])
    .map(v => `<span class="tag ${verClass(v)}">${esc(v)}</span>`).join('');
}

function normTitle(s) {
  return String(s || '').toLowerCase().replace(/祕/g, '秘').replace(/臺/g, '台')
    .replace(/[\s:：·・\-－—_,，.。!！?？'"“”‘’「」『』()（）《》〈〉\[\]【】&＆~～]/g, '');
}
function matchShowtimeFilm(m) {
  if (!ST.data) return null;
  const names = [m.title, m.original_title].map(normTitle).filter(Boolean);
  const films = ST.data.films;
  for (const n of names) {
    const f = films.find(f => normTitle(f.title) === n);
    if (f) return f;
  }
  for (const n of names) {
    if (n.length < 4) continue;
    const f = films.find(f => { const t = normTitle(f.title); return t.length >= 4 && (t.startsWith(n) || n.startsWith(t)); });
    if (f) return f;
  }
  return null;
}
function upcomingShows(filmId) {
  const now = Date.now();
  return ST.data ? ST.data.shows.filter(s => s.f === filmId && s.start > now) : [];
}

function renderShowtimesTab() {
  if (!ST.data) {
    if (ST.error) return `<div class="empty">場次資料無法載入<br><br><button class="btn secondary" data-action="st-reload">重試</button></div>`;
    return '<div class="spinner"></div>';
  }
  ensureDate();
  const dates = stDates();
  const now = Date.now();
  const upd = new Date(ST.data.updated);
  const head = `<div id="st-head">
      <div class="chips">${dates.map(d => `<button class="chip ${d === ST.date ? 'on' : ''}" data-action="st-date" data-date="${d}">${dateLabel(d)}</button>`).join('')}</div>
      <p class="hint" style="margin:2px 4px 10px">台中 ${ST.data.theaters.length} 間影城 · 更新於 ${upd.getMonth() + 1}/${upd.getDate()} ${hhmm(upd)}
        · <button class="linkbtn" data-action="st-reload">${ST.loading ? '更新中…' : '重新整理'}</button></p>
      ${ST.date ? coverageHint(ST.date) : ''}
    </div>`;

  // 依電影分組
  const byFilm = new Map();
  for (const s of ST.data.shows) {
    if (s.d !== ST.date) continue;
    let g = byFilm.get(s.f);
    if (!g) byFilm.set(s.f, g = { film: ST.data.filmById[s.f], total: 0, up: [], theaters: new Set(), vers: new Set() });
    g.total++;
    if (s.start > now) g.up.push(s);
    g.theaters.add(s.t);
    s.v.forEach(v => { if (verClass(v) === 'special') g.vers.add(v); });
  }
  const q = normTitle(ST.query);
  const groups = [...byFilm.values()]
    .filter(g => g.film && (!q || normTitle(g.film.title).includes(q)))
    .sort((a, b) => (b.up.length > 0) - (a.up.length > 0) || b.theaters.size - a.theaters.size || b.total - a.total);

  const rows = groups.map(g => {
    const f = g.film;
    const next = g.up[0];
    const sub = [f.rating, f.runtime ? `${f.runtime} 分` : '', `${g.theaters.size} 間影城`, `${g.total} 場`].filter(Boolean).join(' · ');
    return `<button class="row film-row ${next ? '' : 'past'}" data-action="open-st" data-film="${esc(f.id)}">
        <div class="grow">
          <div class="t">${esc(f.title)}</div>
          <div class="s">${esc(sub)}</div>
          ${g.vers.size ? `<div class="tags">${tagsHTML([...g.vers])}</div>` : ''}
        </div>
        <div class="next">${next ? `<div class="nt">${next.time}</div><div class="nl">下一場</div>` : '<div class="nl">已全部開演</div>'}</div>
      </button>`;
  }).join('');

  // 搜尋時：選的這天沒場次、但其他天有的電影也列出來（例如還沒上映的新片）
  let otherRows = '';
  if (q) {
    const seen = new Set(groups.map(g => g.film.id));
    const others = ST.data.films
      .filter(f => !seen.has(f.id) && normTitle(f.title).includes(q))
      .map(f => ({ f, next: ST.data.shows.find(s => s.f === f.id && s.start > now) }))
      .filter(x => x.next)
      .sort((a, b) => a.next.start - b.next.start);
    otherRows = others.map(({ f, next }) => {
      const [, m, d] = next.d.split('-').map(Number);
      return `<button class="row film-row" data-action="open-st" data-film="${esc(f.id)}">
          <div class="grow"><div class="t">${esc(f.title)}</div>
            <div class="s">${esc([f.rating, f.runtime ? `${f.runtime} 分` : ''].filter(Boolean).join(' · '))}</div></div>
          <div class="next"><div class="nt" style="font-size:15px">${m}/${d} ${next.time}</div><div class="nl">最近一場</div></div>
        </button>`;
    }).join('');
    if (otherRows) otherRows = `<div class="section-label">${groups.length ? '其他日期才有場次' : '這天沒有場次，其他日期有'}</div><div class="list">${otherRows}</div>`;
  }
  const results = groups.length || otherRows
    ? (groups.length ? `<div class="list">${rows}</div>` : '') + otherRows
    : `<div class="empty">${q ? `找不到「${esc(ST.query)}」` : '這天沒有場次資料'}</div>`;
  return `${head}
    <div class="searchbox">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>
      <input id="st-q" type="search" enterkeyhint="search" placeholder="篩選片名" value="${esc(ST.query)}" autocomplete="off">
    </div>
    <div id="st-results">${results}
      <p class="credit">場次資料來自開眼電影網與秀泰官網，實際場次以各影城官網為準。</p>
    </div>`;
}

function openShowtimes(filmId, push = true) {
  if (!ST.data) { toast('場次資料還在載入'); return; }
  ST.filmId = filmId; ST.ver = 'all'; ST.th = 'all'; ST.showStarted = false;
  ensureDate(filmId);
  const el = $('#st-sheet');
  el.hidden = false;
  document.body.style.overflow = 'hidden';
  if (push) history.pushState({ ...(history.state || {}), st: filmId }, '');
  renderStSheet();
  el.scrollTop = 0;
}
function closeShowtimes() {
  ST.filmId = null;
  const el = $('#st-sheet');
  el.hidden = true;
  el.innerHTML = '';
  if ($('#detail').hidden) document.body.style.overflow = '';
}

function renderStSheet() {
  const el = $('#st-sheet');
  if (el.hidden || !ST.data) return;
  const f = ST.data.filmById[ST.filmId];
  if (!f) { el.innerHTML = `<div class="sheet-bar solid safe-top"><button class="round-btn" data-action="close-st">‹</button></div><div class="empty">這部片已經沒有場次資料</div>`; return; }
  const y = el.scrollTop;
  const now = Date.now();
  const filmShows = ST.data.shows.filter(s => s.f === f.id);
  const dates = stDates().filter(d => filmShows.some(s => s.d === d));
  const dayShows = filmShows.filter(s => s.d === ST.date);

  // 版本篩選
  const verCount = new Map();
  for (const s of dayShows) for (const v of s.v) verCount.set(v, (verCount.get(v) || 0) + 1);
  const plainCount = dayShows.filter(s => !s.v.some(v => verClass(v) === 'special')).length;
  const vers = [...verCount.keys()].sort((a, b) => VER_RANK[verClass(a)] - VER_RANK[verClass(b)] || verCount.get(b) - verCount.get(a));
  if (ST.ver !== 'all' && ST.ver !== '_special' && ST.ver !== '_plain' && !verCount.has(ST.ver)) ST.ver = 'all';
  const hasSpecial = vers.some(v => verClass(v) === 'special');

  // 影城篩選
  const thIds = [...new Set(dayShows.map(s => s.t))];
  if (ST.th !== 'all' && !thIds.includes(ST.th)) ST.th = 'all';

  let list = dayShows;
  if (ST.ver === '_special') list = list.filter(s => s.v.some(v => verClass(v) === 'special'));
  else if (ST.ver === '_plain') list = list.filter(s => !s.v.some(v => verClass(v) === 'special'));
  else if (ST.ver !== 'all') list = list.filter(s => s.v.includes(ST.ver));
  if (ST.th !== 'all') list = list.filter(s => s.t === ST.th);
  const started = list.filter(s => s.start <= now);
  const shown = ST.showStarted ? list : list.filter(s => s.start > now);

  const chip = (val, label, n) => `<button class="chip ${ST.ver === val ? 'on' : ''} ${val.startsWith('_') || val === 'all' ? '' : 'v-' + verClass(val)}" data-action="st-ver" data-ver="${esc(val)}">${esc(label)} <span class="n">${n}</span></button>`;
  const verChips = [
    chip('all', '全部', dayShows.length),
    hasSpecial ? chip('_special', '特別廳', dayShows.length - plainCount) : '',
    hasSpecial ? chip('_plain', '一般廳', plainCount) : '',
    ...vers.map(v => chip(v, v, verCount.get(v))),
  ].join('');

  let lastLabel = '';
  const rows = shown.map(s => {
    const th = ST.data.theaterById[s.t];
    const d = new Date(s.start);
    const h = d.getHours();
    const label = h < 5 && s.time < '05:00' ? '凌晨（隔天）' : `${h}:00`;
    let sep = '';
    if (label !== lastLabel) { sep = `<div class="hour-label">${label}</div>`; lastLabel = label; }
    const past = s.start <= now;
    const mins = Math.round((s.start - now) / 60000);
    const soon = !past && mins <= 120 ? `<span class="soon">${mins < 60 ? mins + ' 分鐘後' : Math.floor(mins / 60) + ' 小時 ' + (mins % 60) + ' 分後'}</span>` : '';
    const end = f.runtime ? `<div class="end">~${hhmm(s.start + f.runtime * 60000)}</div>` : '';
    const href = safeUrl(th?.site || '');
    return `${sep}<a class="row show-row ${past ? 'past' : ''}" ${href ? `href="${esc(href)}" target="_blank" rel="noopener"` : ''}>
        <div class="tm"><div class="hhmm">${s.time}</div>${end}</div>
        <div class="grow">
          <div class="t">${esc(th?.name || s.t)}${s.r ? ` <span class="room">${esc(s.r)}</span>` : ''}${past ? ' <span class="started">已開演</span>' : ''}</div>
          <div class="tags">${tagsHTML(s.v, '一般廳')}${soon}</div>
        </div>
        ${href ? '<span class="chev">›</span>' : ''}
      </a>`;
  }).join('');

  el.innerHTML = `<div class="sheet-bar solid safe-top">
      <button class="round-btn" data-action="close-st" aria-label="返回">‹</button>
      <span class="ttl" style="max-width:62%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.title)}</span>
      <span style="width:36px"></span>
    </div>
    <div class="sheet-body">
      <div class="st-film">
        <h2 class="d-title">${esc(f.title)}</h2>
        <div class="d-meta">${f.rating ? `<span class="pill">${esc(f.rating)}</span>` : ''}${f.runtime ? `<span>片長 ${f.runtime} 分</span>` : ''}<span>台中 ${new Set(filmShows.map(s => s.t)).size} 間影城</span></div>
      </div>
      <div class="chips">${dates.map(d => `<button class="chip ${d === ST.date ? 'on' : ''}" data-action="st-date" data-date="${d}">${dateLabel(d)}</button>`).join('')}</div>
      ${coverageHint(ST.date)}
      <div class="chips wrap">${verChips}</div>
      <div class="st-tools">
        <select id="st-th" class="select">
          <option value="all">全部影城（${thIds.length}）</option>
          ${thIds.map(id => ST.data.theaterById[id]).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')).map(t => `<option value="${t.id}" ${ST.th === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
        </select>
        ${started.length ? `<button class="chip" data-action="st-started">${ST.showStarted ? '隱藏' : '顯示'}已開演（${started.length}）</button>` : ''}
      </div>
      ${shown.length ? `<div class="list show-list">${rows}</div>` : `<div class="empty">${list.length ? '這些場次都已開演' : '沒有符合條件的場次'}</div>`}
      <p class="hint">時間下方是依片長估算的散場時間（不含廣告）。點場次會開啟該影城的官網訂票。</p>
      <p class="credit">場次資料來自開眼電影網與秀泰官網，實際場次以各影城官網為準。</p>
    </div>`;
  el.scrollTop = y;
}

document.addEventListener('change', e => {
  if (e.target.dataset.shareOpt) { shareOpts[e.target.dataset.shareOpt] = e.target.checked; renderShareBox(); return; }
  if (e.target.id === 'st-th') { ST.th = e.target.value; renderStSheet(); }
});
// 每分鐘更新「已開演」「幾分鐘後」
setInterval(() => {
  if (!$('#st-sheet').hidden) renderStSheet();
  else if (state.tab === 'showtimes' && document.activeElement?.id !== 'st-q') render();
}, 60000);

/* ===== 設定 ===== */
function openSettings() {
  const el = $('#settings');
  el.hidden = false;
  document.body.style.overflow = 'hidden';
  const key = getKey();
  el.innerHTML = `<div class="sheet-bar solid safe-top">
      <span style="width:60px"></span><span class="ttl">設定</span>
      <button class="btn" style="background:none;color:var(--blue);padding:8px" data-action="close-settings">完成</button>
    </div>
    <div class="sheet-body">
      <div class="section-label">TMDB 金鑰</div>
      <form class="form" id="key-form">
        <input class="input" id="key-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"
          placeholder="貼上 API 金鑰或讀取存取權杖" value="${esc(key)}">
        <button class="btn block" type="submit">儲存並測試</button>
      </form>
      <p class="hint">
        1. 到 <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener">themoviedb.org</a> 免費註冊<br>
        2. 登入後到 <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">設定 → API</a> 申請（用途選個人、非商業）<br>
        3. 複製「API 金鑰」或「API 讀取存取權杖」貼到上面<br>
        金鑰只存在這支手機的瀏覽器裡，不會上傳到任何地方。
      </p>
      <div id="key-status" class="hint"></div>

      <div id="cinema-mgr">${renderCinemas()}</div>

      <div class="section-label">在其他手機使用</div>
      <div class="list">
        <button class="row" style="width:100%;text-align:left" data-action="share-open"><span class="t grow">分享設定到其他手機</span><span class="chev">›</span></button>
        <button class="row" style="width:100%;text-align:left" data-action="import-open"><span class="t grow">從其他手機匯入</span><span class="chev">›</span></button>
      </div>
      <div id="sync-box"></div>

      <div class="section-label">資料</div>
      <div class="list">
        <button class="row" style="width:100%;text-align:left" data-action="clear-favs"><span class="t" style="color:var(--red)">清除所有收藏</span></button>
      </div>

      <p class="credit">電影查詢 · 個人使用<br>電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </div>`;
}
function closeSettings() {
  $('#settings').hidden = true;
  $('#settings').innerHTML = '';
  if ($('#detail').hidden && $('#st-sheet').hidden) document.body.style.overflow = '';
}

async function saveKey(value) {
  const status = $('#key-status');
  const prev = getKey();
  localStorage.setItem(LS.key, value.trim());
  if (!value.trim()) { status.textContent = '已清除金鑰'; resetLists(); return; }
  status.textContent = '測試中…';
  try {
    await tmdb('/movie/now_playing', { region: 'TW' });
    status.innerHTML = '<span style="color:var(--green)">✓ 金鑰可以使用</span>';
    resetLists();
  } catch (e) {
    status.innerHTML = `<span style="color:var(--red)">${esc(errText(e))}</span>`;
    if (e.message === 'BAD_KEY' && prev) localStorage.setItem(LS.key, prev);
  }
}
/* ===== 分享設定到其他手機 ===== */
const SETUP_PREFIX = '#setup=';
const QR_MAX = 2300; // 超過就不產生 QR Code（太密手機掃不到）
const shareOpts = { k: true, c: true, f: true };

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(code) {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
function makeSetupCode() {
  const p = { v: 1 };
  if (shareOpts.k && getKey()) p.k = getKey();
  // 精簡格式讓 QR Code 小一點：預設影城只傳代號（常去加 *），自訂影城傳 [名稱, 網址, 常去]
  if (shareOpts.c && localStorage.getItem(LS.cinemas)) {
    p.c = getCinemas().map(c => {
      const d = DEFAULT_CINEMAS.find(x => x.id === c.id && x.name === c.name && x.url === c.url);
      return d ? c.id + (c.fav ? '*' : '') : [c.name, c.url, c.fav ? 1 : 0];
    });
  }
  if (shareOpts.f && getFavs().length) p.f = getFavs().map(m => [m.id, m.title, m.poster_path || '', m.release_date || '']);
  return b64urlEncode(JSON.stringify(p));
}
function setupLink(code) {
  return location.origin + location.pathname + SETUP_PREFIX + code;
}
// 接受整個連結或只有設定碼
function parseSetup(text) {
  let code = String(text || '').trim();
  const i = code.indexOf(SETUP_PREFIX);
  if (i >= 0) code = code.slice(i + SETUP_PREFIX.length);
  code = code.replace(/[^A-Za-z0-9_-]/g, '');
  if (!code) return null;
  try {
    const p = JSON.parse(b64urlDecode(code));
    if (!p || p.v !== 1) return null;
    if (p.k != null && typeof p.k !== 'string') return null;
    if (p.c != null && !Array.isArray(p.c)) return null;
    if (p.f != null && !Array.isArray(p.f)) return null;
    return p;
  } catch { return null; }
}
function setupSummary(p) {
  const lines = [];
  if (p.k) lines.push('・TMDB 金鑰（取代目前的）');
  if (p.c) lines.push(`・${p.c.length} 間影城連結，${p.c.filter(c => typeof c === 'string' ? c.endsWith('*') : c?.[2]).length} 間常去（取代目前的）`);
  if (p.f) lines.push(`・${p.f.length} 部收藏（加進目前的收藏）`);
  return lines;
}
function applySetup(p) {
  if (p.k) localStorage.setItem(LS.key, p.k.trim());
  if (p.c) {
    const clean = [];
    p.c.forEach((c, i) => {
      if (typeof c === 'string') {
        const d = DEFAULT_CINEMAS.find(x => x.id === c.replace(/\*$/, ''));
        if (d) clean.push({ ...d, fav: c.endsWith('*') });
      } else if (Array.isArray(c) && typeof c[0] === 'string' && safeUrl(c[1])) {
        clean.push({ id: 'c' + Date.now() + i, name: c[0].slice(0, 40), url: safeUrl(c[1]), fav: !!c[2] });
      }
    });
    setCinemas(clean);
  }
  if (p.f) {
    const favs = getFavs();
    const have = new Set(favs.map(f => f.id));
    for (const m of p.f) {
      if (!Array.isArray(m)) continue;
      const [id, title, poster, date] = m;
      if (Number.isInteger(id) && typeof title === 'string' && !have.has(id)) {
        favs.push({ id, title, poster_path: typeof poster === 'string' && poster ? poster : null,
          release_date: typeof date === 'string' ? date : '', vote_average: 0 });
        have.add(id);
      }
    }
    save(LS.favs, favs);
  }
  resetLists();
  refreshCinemas();
}
function confirmImport(p) {
  const lines = setupSummary(p);
  if (!lines.length) { alert('這個設定碼裡沒有任何設定'); return false; }
  if (!confirm('要匯入這些設定嗎？\n\n' + lines.join('\n'))) return false;
  applySetup(p);
  return true;
}

let qrLib;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve();
  return qrLib ||= new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/qrcode.js';
    sc.onload = ok;
    sc.onerror = () => { qrLib = null; fail(new Error('QR')); };
    document.head.appendChild(sc);
  });
}

async function renderShareBox() {
  const box = $('#sync-box');
  if (!box) return;
  const hasKey = !!getKey();
  const hasC = !!localStorage.getItem(LS.cinemas);
  const nFav = getFavs().length;
  const opt = (k, label, enabled) => `<label class="row check ${enabled ? '' : 'disabled'}">
      <input type="checkbox" data-share-opt="${k}" ${shareOpts[k] && enabled ? 'checked' : ''} ${enabled ? '' : 'disabled'}>
      <span class="grow t">${label}</span></label>`;
  const code = makeSetupCode();
  const link = setupLink(code);
  const empty = code === b64urlEncode('{"v":1}');
  box.innerHTML = `<div class="sync-panel">
      <div class="list">
        ${opt('k', hasKey ? 'TMDB 金鑰' : 'TMDB 金鑰（尚未設定）', hasKey)}
        ${opt('c', hasC ? '影城連結與常去影城' : '影城連結（沒有改過，不用分享）', hasC)}
        ${opt('f', `收藏（${nFav} 部）`, nFav > 0)}
      </div>
      ${empty ? '<p class="hint">沒有可以分享的設定。</p>' : `
      <div class="qr" id="qr">${link.length > QR_MAX ? '<p class="hint" style="color:#333">內容太多，無法產生 QR Code。<br>可以取消勾選收藏，或改用下面的連結、設定碼。</p>' : '<div class="spinner" style="margin:60px auto"></div>'}</div>
      <p class="hint" style="text-align:center">另一支手機用相機掃描，會用 Safari 開啟並匯入</p>
      <div class="sync-btns">
        <button class="btn secondary" data-action="copy" data-text="${esc(link)}">複製連結</button>
        <button class="btn secondary" data-action="copy" data-text="${esc(code)}">複製設定碼</button>
        ${navigator.share ? `<button class="btn" data-action="share-link" data-text="${esc(link)}">分享…</button>` : ''}
      </div>
      <p class="hint">
        <b>已經把 App 加到主畫面的手機：</b>主畫面 App 和 Safari 的資料是分開的，請複製「設定碼」，在那支手機的 App 裡打開設定 →「從其他手機匯入」貼上。<br>
        ⚠️ 內含你的 TMDB 金鑰，只傳給自己或信任的人。
      </p>`}
    </div>`;
  if (!empty && link.length <= QR_MAX) {
    try {
      await loadQrLib();
      const qr = window.qrcode(0, 'L');
      qr.addData(link);
      qr.make();
      const el = $('#qr');
      if (el) el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
    } catch {
      const el = $('#qr');
      if (el) el.innerHTML = '<p class="hint" style="color:#333">QR Code 載入失敗，請改用連結或設定碼。</p>';
    }
  }
}

function renderImportBox() {
  const box = $('#sync-box');
  if (!box) return;
  box.innerHTML = `<div class="sync-panel">
      <form class="form" id="import-form">
        <textarea class="input" id="import-text" rows="3" placeholder="貼上另一支手機的設定碼或連結" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <button class="btn block" type="submit">匯入</button>
      </form>
      <p class="hint">在原本的手機打開設定 →「分享設定到其他手機」→「複製設定碼」，傳到這支手機後貼上。</p>
    </div>`;
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('已複製'); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已複製'); } catch { prompt('請手動複製：', t); }
    ta.remove();
  }
}

// 用連結開啟時（#setup=...）自動詢問是否匯入
function handleSetupHash() {
  if (!location.hash.startsWith(SETUP_PREFIX)) return;
  const p = parseSetup(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (!p) { alert('設定連結無效或不完整'); return; }
  if (confirmImport(p) && navigator.standalone === false) {
    alert('匯入完成！\n\n要加到主畫面：按 Safari 的「分享 →加入主畫面」。\n\n加入後如果 App 裡沒有這些設定，請在原手機複製「設定碼」，貼到 App 的設定 →「從其他手機匯入」。');
  } else toast('已匯入設定');
}

function resetLists() {
  for (const k of Object.keys(state.lists)) state.lists[k] = newList();
  render();
}

/* ===== 事件 ===== */
document.addEventListener('click', e => {
  const tabBtn = e.target.closest('#tabbar button');
  if (tabBtn) return switchTab(tabBtn.dataset.tab);

  const card = e.target.closest('.card');
  if (card) return openDetail(+card.dataset.id);

  const a = e.target.closest('[data-action]');
  if (!a) return;
  const act = a.dataset.action;
  if (act === 'open-settings') openSettings();
  else if (act === 'close-settings') closeSettings();
  else if (act === 'close-detail') { if (history.state?.detail) history.back(); else closeDetail(); }
  else if (act === 'open-st') openShowtimes(a.dataset.film);
  else if (act === 'close-st') { if (history.state?.st) history.back(); else closeShowtimes(); }
  else if (act === 'st-date') { ST.date = a.dataset.date; renderStSheet(); render(); }
  else if (act === 'st-ver') { ST.ver = a.dataset.ver; renderStSheet(); }
  else if (act === 'st-started') { ST.showStarted = !ST.showStarted; renderStSheet(); }
  else if (act === 'st-reload') loadShowtimes(true);
  else if (act === 'more' || act === 'retry') loadList(a.dataset.list);
  else if (act === 'fav') {
    const m = $('#detail')._movie;
    if (!m) return;
    const on = toggleFav(m);
    a.classList.toggle('fav-on', on);
    a.textContent = on ? '♥' : '♡';
  } else if (act === 'scroll-showtimes') {
    e.preventDefault();
    $('#showtimes').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else if (act === 'star-cinema') {
    const c = getCinemas(); c[+a.dataset.i].fav = !c[+a.dataset.i].fav; setCinemas(c); refreshCinemas();
  } else if (act === 'del-cinema') {
    const c = getCinemas(); const [gone] = c.splice(+a.dataset.i, 1);
    if (confirm(`刪除「${gone.name}」？`)) { setCinemas(c); refreshCinemas(); }
  } else if (act === 'reset-cinemas') {
    if (confirm('還原成預設影城清單？自己新增的影城會被移除。')) { localStorage.removeItem(LS.cinemas); refreshCinemas(); }
  } else if (act === 'share-open') {
    renderShareBox();
  } else if (act === 'import-open') {
    renderImportBox();
    $('#import-text')?.focus();
  } else if (act === 'copy') {
    copyText(a.dataset.text);
  } else if (act === 'share-link') {
    navigator.share({ title: '電影查詢設定', text: '打開連結匯入電影查詢的設定', url: a.dataset.text }).catch(() => {});
  } else if (act === 'clear-favs') {
    if (confirm('確定清除所有收藏？')) { save(LS.favs, []); toast('已清除'); render(); }
  }
});

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'import-form') {
    const p = parseSetup($('#import-text').value);
    if (!p) { toast('設定碼無效，請確認有完整複製'); return; }
    if (confirmImport(p)) { toast('已匯入設定'); closeSettings(); openSettings(); }
    return;
  }
  if (e.target.id === 'key-form') saveKey($('#key-input').value);
  else if (e.target.id === 'add-cinema') {
    const f = new FormData(e.target);
    const url = safeUrl(String(f.get('url')).trim());
    if (!url) return toast('網址格式不正確');
    const c = getCinemas();
    c.push({ id: 'c' + Date.now(), name: String(f.get('name')).trim(), url, fav: true });
    setCinemas(c);
    toast('已新增並設為常去');
    refreshCinemas();
  }
});

let searchTimer;
document.addEventListener('input', e => {
  if (e.target.id === 'st-q') { ST.query = e.target.value; render(); return; }
  if (e.target.id !== 'q') return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(e.target.value), 450);
});
document.addEventListener('keydown', e => {
  if (e.target.id === 'q' && e.key === 'Enter') { clearTimeout(searchTimer); runSearch(e.target.value); e.target.blur(); }
  if (e.key === 'Escape') {
    if (!$('#settings').hidden) closeSettings();
    else if (!$('#st-sheet').hidden) history.state?.st ? history.back() : closeShowtimes();
    else if (!$('#detail').hidden) history.state?.detail ? history.back() : closeDetail();
  }
});
function runSearch(q) {
  q = q.trim();
  if (q === state.query) return;
  state.query = q;
  state.lists.search = newList();
  if (q) loadList('search'); else render();
}

// 支援 iOS 左滑返回 / 瀏覽器返回鍵關閉詳細頁
window.addEventListener('popstate', ev => {
  const st = ev.state || {};
  if (!st.st && !$('#st-sheet').hidden) closeShowtimes();
  if (st.detail) { if (state.detailId !== st.detail) openDetail(st.detail, false); }
  else if (!$('#detail').hidden) closeDetail();
  if (st.st && $('#st-sheet').hidden) openShowtimes(st.st, false);
});

// 詳細頁往下捲時，頂部列改為不透明
$('#detail').addEventListener('scroll', e => {
  const bar = $('.sheet-bar', e.target);
  if (bar) bar.classList.toggle('solid', e.target.scrollTop > 140);
}, { passive: true });

$('#btn-settings').addEventListener('click', openSettings);
handleSetupHash();
history.replaceState(null, '');
render();
loadShowtimes();
// 從背景回到前景時，資料超過 30 分鐘就重新抓
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - ST.fetchedAt > 30 * 60 * 1000) loadShowtimes(true);
});
