// Minimal Upstash REST client: no dependency, one round trip per call.
const URL_ = process.env.KV_REST_API_URL;
const TOKEN = process.env.KV_REST_API_TOKEN;

async function post(path, body) {
  const r = await fetch(URL_ + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('redis ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

export async function cmd(...args) {
  const j = await post('', args);
  if (j.error) throw new Error('redis: ' + j.error);
  return j.result;
}

export async function pipe(cmds) {
  const out = await post('/pipeline', cmds);
  for (const j of out) if (j.error) throw new Error('redis: ' + j.error);
  return out.map(j => j.result);
}

// every key shares the {sb} hash tag so scripts may touch them together
export const K = {
  seq: '{sb}:seq',
  log: '{sb}:log',
  seeded: '{sb}:seeded',
  doc: p => '{sb}:doc:' + p,
  col: c => '{sb}:col:' + c,
  asset: id => '{sb}:asset:' + id,
  backup: '{sb}:backup:last'
};

// history: "<ms>|<json>" entries, newest first
export const HIST_MAX = 60;
export const HIST_GAP = 10 * 60 * 1000;
K.hist = p => '{sb}:hist:' + p;
K.histAt = p => '{sb}:histat:' + p;
K.ghSeq = '{sb}:gh:seq';

export const isSizeError = e => /max request size exceeded|^redis 413\b/i.test(String(e && e.message || e));

// Batch MGETs and halve any batch that still exceeds Upstash's 10 MB limit.
export async function mget(keys, batchSize = 8) {
  if (!keys.length) return [];
  const out = new Array(keys.length);
  async function read(start, end) {
    const slice = keys.slice(start, end);
    try {
      const vals = await cmd('MGET', ...slice) || [];
      for (let i = 0; i < slice.length; i++) out[start + i] = vals[i] ?? null;
    } catch (e) {
      if (slice.length > 1 && isSizeError(e)) {
        const mid = start + Math.ceil(slice.length / 2);
        await read(start, mid);
        await read(mid, end);
        return;
      }
      throw e;
    }
  }
  for (let i = 0; i < keys.length; i += batchSize) await read(i, Math.min(i + batchSize, keys.length));
  return out;
}

// Read a full Redis list, falling back to chunked LRANGE if it exceeds Upstash's 10 MB limit.
export async function lrange(key, batchSize = 8) {
  try {
    return await cmd('LRANGE', key, 0, -1) || [];
  } catch (e) {
    if (!isSizeError(e)) throw e;
  }
  const len = Number(await cmd('LLEN', key) || 0);
  if (!len) return [];
  const out = [];
  async function read(start, end) {
    try {
      const vals = await cmd('LRANGE', key, start, end - 1) || [];
      for (let i = 0; i < vals.length; i++) out[start + i] = vals[i];
    } catch (e) {
      if (end - start > 1 && isSizeError(e)) {
        const mid = start + Math.ceil((end - start) / 2);
        await read(start, mid);
        await read(mid, end);
        return;
      }
      throw e;
    }
  }
  for (let i = 0; i < len; i += batchSize) await read(i, Math.min(i + batchSize, len));
  return out.filter(v => v !== undefined);
}

export async function scanKeys(match) {
  const out = []; let cursor = '0';
  do { const [c, keys] = await cmd('SCAN', cursor, 'MATCH', match, 'COUNT', 500); cursor = String(c); out.push(...keys); } while (cursor !== '0');
  return out;
}
