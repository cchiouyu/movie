// 台灣機房的代抓服務：只替排程抓威秀、王牌的官網（這兩個網站擋國外主機；新光連台灣機房也擋，改用 iPhone 捷徑）
// 部署在 Google Cloud Run（asia-east1 彰化），由 GitHub Actions 的 scripts/scrape.mjs 呼叫
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const TOKEN = process.env.RELAY_TOKEN || '';
const ALLOW = (process.env.ALLOW_HOSTS || 'www.vscinemas.com.tw,www.skcinemas.com,www.acecinema.com.tw')
  .split(',').map(s => s.trim()).filter(Boolean);
const UA = 'Mozilla/5.0 (personal showtime viewer; low frequency)';

function tokenOk(given) {
  if (!TOKEN || typeof given !== 'string') return false;
  const a = Buffer.from(given), b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}
const allowed = u => u.protocol === 'https:' && ALLOW.includes(u.hostname);

// 網址格式錯誤、對方中途斷線：只結束這一個請求，不要讓整個服務停掉
http.createServer((req, res) => handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); })).listen(process.env.PORT || 8080);

async function handle(req, res) {
  const u = new URL(req.url, 'http://relay');
  if (u.pathname === '/health') return res.end('ok');
  if (!tokenOk(req.headers['x-relay-token'])) { res.writeHead(401); return res.end('unauthorized'); }

  let target;
  try { target = new URL(u.searchParams.get('url') || ''); } catch { res.writeHead(400); return res.end('bad url'); }
  if (!allowed(target)) { res.writeHead(403); return res.end('host not allowed'); }

  // 轉送 GET／POST（有些網站的場次要用 POST 查）
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  try {
    const r = await fetch(target, {
      method: req.method === 'POST' ? 'POST' : 'GET',
      headers: {
        'user-agent': UA,
        'accept-language': 'zh-TW,zh;q=0.9',
        accept: req.headers.accept || '*/*',
        ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}),
      },
      body: req.method === 'POST' ? body : undefined,
      redirect: 'follow',
      signal: AbortSignal.timeout(25000),
    });
    const finalUrl = new URL(r.url);
    if (!allowed(finalUrl)) { res.writeHead(403); return res.end('redirected to a host that is not allowed'); }
    const buf = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, {
      'content-type': r.headers.get('content-type') || 'application/octet-stream',
      'x-final-url': r.url,
    });
    res.end(buf);
  } catch (e) {
    res.writeHead(502);
    res.end('fetch failed: ' + e.message + (e.cause ? ' / ' + (e.cause.code || e.cause.message) : ''));
  }
}
