// Image upload: raw image bytes in, {id} out. Served back at /_blob/<id>.
import { put } from '@vercel/blob';
import { cmd, K } from '../lib/redis.js';

const EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' };

export async function POST(req) {
  const type = (req.headers.get('content-type') || '').split(';')[0].trim();
  if (!EXT[type]) return Response.json({ error: 'not an image' }, { status: 415 });
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return Response.json({ error: 'empty' }, { status: 400 });
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  try {
    const b = await put('img/' + id + '.' + EXT[type], buf, { access: 'public', contentType: type, addRandomSuffix: false });
    await cmd('SET', K.asset(id), b.url);
    return Response.json({ id });
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'upload failed' }, { status: 500 });
  }
}
