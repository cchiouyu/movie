// 測試用：看威秀官網各版本寫的片長、有沒有票價說明（只讀電影介紹頁）
import { fetchRelay, text } from './sources.mjs';
const B = 'https://www.vscinemas.com.tw/film/';
const seen = new Map();
{
  const h = await fetchRelay(B + 'detail.aspx?id=8941');
  for (const m of h.matchAll(/<a [^>]*detail\.aspx\?id=(\d+)[^>]*>([\s\S]*?)<\/a>/g)) { const t = text(m[2]) || (m[0].match(/(?:title|alt)="([^"]+)"/) || [])[1]; if (t && !/^more$/i.test(t)) seen.set(m[1], t); }
  console.log([...seen].map(([i, t]) => `${i} ${t}`).join('｜').slice(0, 5000));
}
const ids = [...new Set(['9193', '9037', ...[...seen].filter(([, t]) => /復仇者|沙丘|袒裎/.test(t)).map(([i]) => i)])];
for (const i of ids) {
  try {
    const h = await fetchRelay(B + 'detail.aspx?id=' + i), t = h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/td)[^>]*>/gi, '\n').split('\n').map(text).filter(Boolean);
    console.log(`\n#### ${i} ${seen.get(i) || ''}（${h.length} 字）`);
    console.log(t.filter(x => /片長|票價|加價|差額|異動|彩蛋|時\s*\d+\s*分|INFINITY|\bIV\b/.test(x)).slice(0, 40).map(x => x.slice(0, 300)).join('\n'));
  } catch (e) { console.log(i, e.message.slice(0, 120)); }
}
