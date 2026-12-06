// JavaScript-free, crawler-friendly views of the Scrapbook.
//   /read                 -> semantic HTML index      (?format=md|json to change)
//   /read/<id>            -> one note as HTML
//   /read/<id>.md         -> one note as Markdown
//   /read/<id>.json       -> one note as JSON
//   /read/index.json      -> the whole index as JSON
// An Accept: text/markdown header (with no text/html) also selects Markdown.
import {
  loadContent, findPage, originOf, headers, pageMarkdown, pageHtml, indexMarkdown,
  indexHtml, jsonIndex, jsonPage, notFoundHtml
} from '../lib/ai-content.js';

const send = (body, type, status = 200, extra = {}) => new Response(body, {
  status, headers: {
    ...headers[type], ...extra,
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https:; style-src 'unsafe-inline'"
  }
});

export async function GET(req) {
  try {
    const u = new URL(req.url);
    let slug = (u.searchParams.get('slug') || u.searchParams.get('id') || '').replace(/^\/+|\/+$/g, '');
    let format = u.searchParams.get('format') || '';
    const ext = /^(.*)\.(md|markdown|txt|json|html)$/i.exec(slug);
    if (ext) {
      slug = ext[1];
      const e = ext[2].toLowerCase();
      if (!format) format = e === 'json' ? 'json' : e === 'html' ? 'html' : 'md';
    }
    const accept = req.headers.get('accept') || '';
    if (!format && /text\/(markdown|plain)/i.test(accept) && !/text\/html/i.test(accept)) format = 'md';

    const origin = originOf(req);
    const data = await loadContent(origin);

    if (!slug || slug === 'index') {
      if (format === 'md') return send(indexMarkdown(data), 'md');
      if (format === 'json') return send(JSON.stringify(jsonIndex(data), null, 2) + '\n', 'json');
      return send(indexHtml(data), 'html');
    }

    const page = findPage(data, slug);
    if (!page) {
      if (format === 'md') return send('# Not found\n\nNo note has the ID `' + slug + '`. See /read.\n', 'md', 404);
      if (format === 'json') return send(JSON.stringify({ error: 'not found', id: slug }) + '\n', 'json', 404);
      return send(notFoundHtml(origin, slug), 'html', 404);
    }

    if (format === 'md') return send(pageMarkdown(data, page), 'md');
    if (format === 'json') return send(JSON.stringify(jsonPage(data, page), null, 2) + '\n', 'json');
    const link = '<' + origin + '/read/' + encodeURIComponent(page.id) + '>; rel="canonical", '
      + '<' + origin + '/read/' + encodeURIComponent(page.id) + '.md>; rel="alternate"; type="text/markdown", '
      + '<' + origin + '/read/' + encodeURIComponent(page.id) + '.json>; rel="alternate"; type="application/json"';
    return send(pageHtml(data, page), 'html', 200, { Link: link });
  } catch (e) {
    console.error('read', e);
    return send('# Server error\n\nCould not read the shared store. Try again later.\n', 'md', 500);
  }
}
