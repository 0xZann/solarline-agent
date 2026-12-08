// Sonarline: $SNRL holder check, shared by api/holder.js and api/chat.js.
// Files starting with "_" are not exposed as routes on Vercel.
// Optional env: ELYSIUM_RPC_URL, HOLDER_MIN_USD (default 20), HOLDER_DAILY_LIMIT (default 50).

const SNRL = '0x9c07cc15cca72911503459f639dd04c9d0e23ac3';
const RPC = process.env.ELYSIUM_RPC_URL || 'https://rpc.elysium.kinetiq.xyz';
const MIN_USD = parseFloat(process.env.HOLDER_MIN_USD || '20');
const LIMIT = parseInt(process.env.HOLDER_DAILY_LIMIT || '50', 10);

const cache = new Map(); // address -> { at, result }
let px = { at: 0, v: 0 };

async function post(url, body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) throw new Error('rpc status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function call(data) {
  const j = await post(RPC, { jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: SNRL, data }, 'latest'] });
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return j.result;
}

async function price() {
  if (Date.now() - px.at < 60000 && px.v) return px.v;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch('https://api.montramarkets.xyz/api/tokens/' + SNRL, { headers: { accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) throw new Error('price status ' + r.status);
    const j = await r.json();
    const v = parseFloat(j.priceUsd);
    if (!(v > 0)) throw new Error('no price');
    px = { at: Date.now(), v };
    return v;
  } finally { clearTimeout(t); }
}

async function check(address) {
  const a = String(address || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error('bad_address');
  const hit = cache.get(a);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.result;
  const [raw, dec, p] = await Promise.all([
    call('0x70a08231' + a.slice(2).padStart(64, '0')),
    call('0x313ce567').catch(() => '0x12'),
    price(),
  ]);
  const d = parseInt(dec, 16) || 18;
  const big = BigInt(raw && raw !== '0x' ? raw : '0x0');
  const balance = Number(big / 10n ** BigInt(Math.max(0, d - 6))) / 1e6;
  const usd = balance * p;
  const result = { address: a, balance, usd, priceUsd: p, ok: usd >= MIN_USD, minUsd: MIN_USD, limit: LIMIT };
  cache.set(a, { at: Date.now(), result });
  if (cache.size > 5000) cache.clear();
  return result;
}

module.exports = { check, MIN_USD, LIMIT, SNRL };
