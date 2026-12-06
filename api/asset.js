// Restore image asset mappings (asset id -> Blob URL) from a backup.
//   POST {assets:{id:url, ...}} | {assets:[{id,url}, ...]} | {id,url}
// Uploaded images live in Blob; this mapping in Redis is what /_blob/<id> looks up,
// so restoring a backup after Redis data loss needs it too.
import { cmd, K } from '../lib/redis.js';

const ID = /^[a-z0-9]{6,40}$/;
const URL_RE = /^https?:\/\/\S+$/;

export async function POST(req) {
  try {
    const body = await req.json();
    const raw = body && body.assets;
    const list = Array.isArray(raw) ? raw
      : raw && typeof raw === 'object' ? Object.entries(raw).map(([id, url]) => ({ id, url }))
      : body && body.id ? [{ id: body.id, url: body.url }] : [];
    if (!list.length || list.length > 500) return Response.json({ error: 'bad request' }, { status: 400 });
    const pairs = [];
    for (const a of list) {
      if (!a || !ID.test(String(a.id || '')) || !URL_RE.test(String(a.url || ''))) return Response.json({ error: 'bad asset' }, { status: 400 });
      pairs.push(K.asset(a.id), String(a.url));
    }
    for (let i = 0; i < pairs.length; i += 400) await cmd('MSET', ...pairs.slice(i, i + 400));
    return Response.json({ ok: true, restored: list.length });
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'server' }, { status: 500 });
  }
}
