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
  asset: id => '{sb}:asset:' + id
};
