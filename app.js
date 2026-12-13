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

const TAB_TITLES = { now: '上映中', upcoming: '即將上映', search: '搜尋', favs: '收藏', cinemas: '影城' };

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
  return `<p class="hint" style="margin-top:4px">按 ☆ 設為常去影城，電影頁的「查場次」會優先列出它們。也可以加入你常去分店的場次頁網址。</p>
    <div class="section-label">影城</div>
    <div class="list">${rows || '<div class="row"><div class="grow s">沒有影城</div></div>'}</div>
    <div class="section-label">新增影城</div>
    <form class="form" id="add-cinema">
      <input class="input" name="name" placeholder="名稱，例如：威秀 信義" required maxlength="40">
      <input class="input" name="url" type="url" placeholder="網址，例如：https://..." required>
      <button class="btn block" type="submit">新增</button>
    </form>
    <div style="text-align:center;margin-top:18px"><button class="btn danger" data-action="reset-cinemas">還原預設影城</button></div>`;
}

function render() {
  $('#title').textContent = TAB_TITLES[state.tab];
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  const view = $('#view');
  if (state.tab === 'search') {
    // 搜尋框已存在時只更新結果，避免輸入時鍵盤被收起
    if ($('#q', view)) {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderSearch();
      $('#search-results', view).replaceWith($('#search-results', tmp));
      return;
    }
    view.innerHTML = renderSearch();
    return;
  }
  const fn = { now: renderNow, upcoming: renderUpcoming, favs: renderFavs, cinemas: renderCinemas }[state.tab];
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
  document.body.style.overflow = '';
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
        ${showCinemas.map(c => `<a class="row" href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener">
            <div class="grow"><div class="t" style="color:var(--text)">${c.fav ? '★ ' : ''}${esc(c.name)}</div><div class="s">到官網查詢場次</div></div><span>›</span></a>`).join('')}
        <a class="row" href="${google}" target="_blank" rel="noopener">
          <div class="grow"><div class="t" style="color:var(--text)">Google 搜尋場次</div><div class="s">${esc(d.title)} 場次 時刻表</div></div><span>›</span></a>
      </div>
      <p class="hint">${starred.length ? '只顯示常去影城，可在「影城」分頁調整。' : '在「影城」分頁按 ☆ 設定常去影城，這裡就只會列出它們。'}</p>

      <p class="credit">電影資料來自 TMDB。This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </div>`;
}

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
  if ($('#detail').hidden) document.body.style.overflow = '';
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
    const c = getCinemas(); c[+a.dataset.i].fav = !c[+a.dataset.i].fav; setCinemas(c); render();
  } else if (act === 'del-cinema') {
    const c = getCinemas(); const [gone] = c.splice(+a.dataset.i, 1);
    if (confirm(`刪除「${gone.name}」？`)) { setCinemas(c); render(); }
  } else if (act === 'reset-cinemas') {
    if (confirm('還原成預設影城清單？自己新增的影城會被移除。')) { localStorage.removeItem(LS.cinemas); render(); }
  } else if (act === 'clear-favs') {
    if (confirm('確定清除所有收藏？')) { save(LS.favs, []); toast('已清除'); render(); }
  }
});

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'key-form') saveKey($('#key-input').value);
  else if (e.target.id === 'add-cinema') {
    const f = new FormData(e.target);
    const url = safeUrl(String(f.get('url')).trim());
    if (!url) return toast('網址格式不正確');
    const c = getCinemas();
    c.push({ id: 'c' + Date.now(), name: String(f.get('name')).trim(), url, fav: true });
    setCinemas(c);
    toast('已新增並設為常去');
    render();
  }
});

let searchTimer;
document.addEventListener('input', e => {
  if (e.target.id !== 'q') return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(e.target.value), 450);
});
document.addEventListener('keydown', e => {
  if (e.target.id === 'q' && e.key === 'Enter') { clearTimeout(searchTimer); runSearch(e.target.value); e.target.blur(); }
  if (e.key === 'Escape') {
    if (!$('#settings').hidden) closeSettings();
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
  if (ev.state?.detail) openDetail(ev.state.detail, false);
  else if (!$('#detail').hidden) closeDetail();
});

// 詳細頁往下捲時，頂部列改為不透明
$('#detail').addEventListener('scroll', e => {
  const bar = $('.sheet-bar', e.target);
  if (bar) bar.classList.toggle('solid', e.target.scrollTop > 140);
}, { passive: true });

$('#btn-settings').addEventListener('click', openSettings);
history.replaceState(null, '');
render();
