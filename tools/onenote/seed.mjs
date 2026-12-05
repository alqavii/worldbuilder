import fs from 'fs'; import path from 'path'; import { marked } from 'marked';
marked.setOptions({ breaks: true, gfm: true });
const site = process.argv[2] || '../../vennsa';
const side = fs.readFileSync(site + '/sidebar.md', 'utf8').split('\n');
const items = []; const pages = {}; let sec = null, n = 0;
const id = () => 'p' + (++n).toString(36).padStart(3, '0');
for (const line of side) {
  const s = line.match(/^-\s+\*\*(.+?)\*\*/); const l = line.match(/\[(.+?)\]\((.+?\.md)\)/);
  if (s) { sec = id(); items.push({ id: sec, title: s[1], depth: 0 }); pages[sec] = { blocks: [] }; }
  else if (l) {
    const pid = id(); items.push({ id: pid, title: l[1], depth: 1 });
    let md = fs.readFileSync(path.join(site, l[2]), 'utf8').replace(/^# .*\n+/, '');
    md = md.replace(/\*\(empty page\)\*\n?/, '');
    const parts = md.split(/^!\[[^\]]*\]\(\.\.\/(images\/[^)]+)\)\s*$/m);
    const blocks = [];
    parts.forEach((p, i) => {
      if (i % 2) blocks.push({ id: 'b' + blocks.length, type: 'image', src: p });
      else { const h = marked.parse(p).trim(); if (h) blocks.push({ id: 'b' + blocks.length, type: 'text', html: h }); }
    });
    pages[pid] = { blocks };
  }
}
// timeline for Historical Timeline section from page titles
const ht = items.find(x => x.title === 'Historical Timeline');
const ev = items.filter(x => /^Vennsa – \d{4}:/.test(x.title)).map((x, i) => { const m = x.title.match(/(\d{4}): (.+)/); return { id: 'e' + i, date: m[1], title: m[2], note: '' }; }).sort((a, b) => a.date - b.date);
const tlId = 'tl-' + ht.id;
items.splice(items.indexOf(ht) + 1, 0, { id: tlId, title: 'Timeline', depth: 1 });
pages[ht.id] = { blocks: [] };
pages[tlId] = { blocks: [{ id: 'b0', type: 'timeline', title: 'Vennsa through the decades', events: ev }] };
fs.writeFileSync(process.argv[3] || '../../scrapbook/seed.json', JSON.stringify({ items, pages }));
const sizes = Object.entries(pages).map(([k, v]) => [k, JSON.stringify(v).length]).sort((a, b) => b[1] - a[1]);
console.log(items.length, JSON.stringify({ items, pages }).length, sizes.slice(0, 4));
