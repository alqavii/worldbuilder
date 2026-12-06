// /sitemap.xml — every readable note plus its Markdown and JSON alternatives.
import { loadContent, originOf, headers, sitemapXml } from '../lib/ai-content.js';

export async function GET(req) {
  try {
    const data = await loadContent(originOf(req));
    return new Response(sitemapXml(data), { status: 200, headers: headers.xml });
  } catch (e) {
    console.error('sitemap', e);
    return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>',
      { status: 500, headers: headers.xml });
  }
}
