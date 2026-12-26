// Sonarline: $SNRL holder check on Robinhood Chain, shared by api/holder.js and api/chat.js.
// The price comes from the deepest pool, or from the Pons bonding curve before there is one. Optional env: ROBINHOOD_RPC_URL, HOLDER_MIN_USD (default 20), HOLDER_DAILY_LIMIT (default 50).
const { SNRL, rpc, pools, curve } = require('./_dex');
const MIN_USD = parseFloat(process.env.HOLDER_MIN_USD || '20');
const LIMIT = parseInt(process.env.HOLDER_DAILY_LIMIT || '50', 10);
const cache = new Map(); // address -> { at, result }
let px = { at: 0, v: 0 };
const call = data => rpc('eth_call', [{ to: SNRL, data }, 'latest']);

async function price() {
  if (Date.now() - px.at < 60000 && px.v) return px.v;
  const v = parseFloat(((await pools(SNRL).catch(() => []))[0] || await curve(SNRL) || {}).priceUsd);
  if (!(v > 0)) throw new Error('no price');
  px = { at: Date.now(), v };
  return v;
}
async function check(address) {
  if (!SNRL) throw new Error('not_live');
  const a = String(address || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error('bad_address');
  const hit = cache.get(a);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.result;
  const [raw, dec, p] = await Promise.all([call('0x70a08231' + a.slice(2).padStart(64, '0')), call('0x313ce567').catch(() => '0x12'), price()]);
  const d = parseInt(dec, 16) || 18, big = BigInt(raw && raw !== '0x' ? raw : '0x0');
  const balance = Number(big / 10n ** BigInt(Math.max(0, d - 6))) / 1e6, usd = balance * p;
  const result = { address: a, balance, usd, priceUsd: p, ok: usd >= MIN_USD, minUsd: MIN_USD, limit: LIMIT };
  cache.set(a, { at: Date.now(), result });
  if (cache.size > 5000) cache.clear();
  return result;
}
module.exports = { check, MIN_USD, LIMIT, SNRL };
