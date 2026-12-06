// GET /api/backup-status -> how far behind the GitHub snapshot is (used by the app to warn).
import { cmd, K } from '../lib/redis.js';

export async function GET() {
  try {
    const [seq, bseq, raw] = await Promise.all([cmd('GET', K.seq), cmd('GET', K.ghSeq), cmd('GET', K.backup)]);
    let last = null; try { last = raw ? JSON.parse(raw) : null; } catch (e) {}
    const pending = String(seq || 0) !== String(bseq || '');
    const age = last && last.at ? Date.now() - last.at : null;
    const healthy = !last ? true : !!last.ok && (!pending || age < 2 * 3600 * 1000);
    return Response.json({ seq: Number(seq || 0), backupSeq: Number(bseq || 0), pending, last, age, healthy });
  } catch (e) {
    console.error(e);
    return Response.json({ healthy: false, error: 'backup status unavailable' }, { status: 500 });
  }
}
