// /_blob/<id> -> the image's public Blob URL (ids never change, so cache forever).
import { cmd, K } from '../lib/redis.js';

export async function GET(req) {
  const id = new URL(req.url).searchParams.get('id') || '';
  if (!/^[a-z0-9]{6,40}$/.test(id)) return new Response('Not found', { status: 404 });
  const url = await cmd('GET', K.asset(id));
  if (!url) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(null, { status: 308, headers: { Location: url, 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } });
}
