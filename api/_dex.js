// Sonarline: shared Robinhood Chain (chain ID 4663) helpers. Prices and pools come from DexScreener, no key needed.
const CHAIN = 'robinhood';
const RPC = process.env.ROBINHOOD_RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const EXPLORER = 'https://robinhoodchain.blockscout.com';
// $SNRL contract on Robinhood Chain. Set SNRL_CA in Vercel after launch; empty means "not live yet".
const SNRL = (String(process.env.SNRL_CA || '').trim().match(/^0x[0-9a-fA-F]{40}$/) || [''])[0].toLowerCase();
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
  const j = await getJSON(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, 6000);
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return j.result;
}
const shape = p => ({
  chain: CHAIN, pair: p.pairAddress, url: p.url, dex: p.dexId, base: p.baseToken, quote: p.quoteToken,
  priceUsd: p.priceUsd, priceNative: p.priceNative, marketCap: p.marketCap, fdv: p.fdv, liquidityUsd: p.liquidity?.usd,
  volume: p.volume, txns: p.txns, priceChange: p.priceChange, createdAt: p.pairCreatedAt,
  image: p.info?.imageUrl, websites: p.info?.websites || [], socials: p.info?.socials || [], updated: new Date().toISOString(),
});
module.exports = { CHAIN, RPC, EXPLORER, SNRL, num, getJSON, pools, best, rpc, shape, liq };
