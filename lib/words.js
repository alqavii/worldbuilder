// Canonical word counter shared across api/activity.js, api/db.js, and lib/ai-content.js.
// Matches the browser editor's Project stats (index.html analyse()):
//   - Block/break HTML tags create word boundaries; inline tags (strong, em, ...) do not.
//   - Named and numeric HTML entities are decoded before matching words.
//   - Counts letter-led words (including internal apostrophes/hyphens) in text, timelines, and tables.

const ENT = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  mdash: '—', ndash: '–', hellip: '…', middot: '·',
  copy: '©', reg: '®', trade: '™', deg: '°', times: '×', divide: '÷',
  minus: '−', plusmn: '±', laquo: '«', raquo: '»',
  frac14: '¼', frac12: '½', frac34: '¾', euro: '€', pound: '£', yen: '¥', cent: '¢',
  sect: '§', para: '¶'
};

const BLOCK_TAG_RE = /<\/?(?:br|hr|p|li|ul|ol|h[1-6]|blockquote|div|tr|td|th|pre|table|thead|tbody|tfoot)\b[^>]*>/gi;
const WORD_RE = /[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*/g;

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const hex = e[1] === 'x' || e[1] === 'X';
      const cp = parseInt(hex ? e.slice(2) : e.slice(1), hex ? 16 : 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
    }
    return ENT[e.toLowerCase()] ?? ' ';
  });
}

export function extractDocText(d) {
  let text = '';
  for (const b of (d && d.blocks) || []) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'text') {
      const clean = String(b.html || '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(BLOCK_TAG_RE, '\n')
        .replace(/<[^>]+>/g, '');
      text += ' ' + decodeEntities(clean);
    } else if (b.type === 'timeline') {
      for (const e of b.events || []) {
        if (!e) continue;
        text += ' ' + [e.date, e.title, e.note].filter(Boolean).join(' ');
      }
    } else if (b.type === 'table') {
      const parts = [b.title || ''];
      for (const c of b.cols || []) parts.push((c && c.name) || '');
      for (const r of b.rows || []) if (Array.isArray(r)) parts.push(r.join(' '));
      text += ' ' + parts.filter(Boolean).join(' ');
    }
  }
  return text;
}

export function countWordsInText(text) {
  return (String(text ?? '').match(WORD_RE) || []).length;
}

export function countDocWords(d) {
  return countWordsInText(extractDocText(d));
}
