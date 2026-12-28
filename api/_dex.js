// Sonarline: shared Base (chain ID 8453) helpers. Prices and pools come from DexScreener, no key needed.
const CHAIN = 'base';
const RPCS = [process.env.BASE_RPC_URL, 'https://mainnet.base.org', 'https://base-rpc.publicnode.com'].filter(Boolean);
const EXPLORER = 'https://base.blockscout.com';
// $SNRL contract on Base. Set SNRL_CA in Vercel after launch; empty means "not live yet".
// The earlier $SNRL contracts on Robinhood Chain and Elysium are never accepted as the Base one.
const OLD = ['0xe22b99ee3311d8a718abf6281ce296b3a81a6b29', '0x9c07cc15cca72911503459f639dd04c9d0e23ac3'];
const SNRL = [(String(process.env.SNRL_CA || '').trim().match(/^0x[0-9a-fA-F]{40}$/) || [''])[0].toLowerCase()].find(a => !OLD.includes(a)) || '';
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

async function getJSON(url, opt = {}, ms = 7000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, headers: { accept: 'application/json', 'user-agent': 'SonarlineAgent/1.0', ...(opt.headers || {}) }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
const liq = p => num(p && p.liquidity && p.liquidity.usd) || 0;
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

// every pool where the token is the base asset, deepest first
async function pools(token) {
  const j = await getJSON(`https://api.dexscreener.com/token-pairs/v1/${CHAIN}/${token}`);
  return (Array.isArray(j) ? j : []).filter(p => same(p.baseToken && p.baseToken.address, token)).sort((a, b) => liq(b) - liq(a));
}
// deepest pool for up to 60 tokens at once: Map(address -> pair)
async function best(tokens) {
  const out = new Map(), parts = [];
  for (let i = 0; i < tokens.length && i < 60; i += 30) parts.push(tokens.slice(i, i + 30));
  for (const l of await Promise.all(parts.map(p => getJSON(`https://api.dexscreener.com/tokens/v1/${CHAIN}/${p.join(',')}`).catch(() => []))))
    for (const p of Array.isArray(l) ? l : []) { const a = String(p.baseToken && p.baseToken.address || '').toLowerCase(); if (a && (!out.has(a) || liq(p) > liq(out.get(a)))) out.set(a, p); }
  return out;
}
async function rpc(method, params) {
  let last;
  for (const url of RPCS) try { return await ask(url, method, params); } catch (e) { last = e; } // next node when one is busy
  throw last;
}
async function ask(url, method, params) {
  const j = await getJSON(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, 6000);
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return j.result;
}
const shape = p => ({
  chain: CHAIN, pair: p.pairAddress, url: p.url, dex: p.dexId, base: p.baseToken, quote: p.quoteToken,
  priceUsd: p.priceUsd, priceNative: p.priceNative, marketCap: p.marketCap, fdv: p.fdv, liquidityUsd: p.liquidity?.usd,
  volume: p.volume, txns: p.txns, priceChange: p.priceChange, createdAt: p.pairCreatedAt,
  image: p.info?.imageUrl, websites: p.info?.websites || [], socials: p.info?.socials || [], updated: new Date().toISOString(),
});
module.exports = { CHAIN, EXPLORER, SNRL, num, getJSON, pools, best, rpc, shape, liq };
