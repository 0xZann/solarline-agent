// Sonarline: small key-value store. Uses Upstash Redis when it is connected in Vercel
// (KV_REST_API_URL + KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const ready = !!(URL_ && TOKEN);

async function pipe(cmds) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(URL_.replace(/\/+$/, '') + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(cmds), signal: ctl.signal });
    if (!r.ok) throw new Error('store status ' + r.status);
    return (await r.json()).map(x => { if (x.error) throw new Error(x.error); return x.result; });
  } finally { clearTimeout(t); }
}
const cmd = async (...a) => (await pipe([a]))[0];
module.exports = { ready, pipe, cmd };
