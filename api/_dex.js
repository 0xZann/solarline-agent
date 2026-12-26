// Sonarline: shared Robinhood Chain (chain ID 4663) helpers. Prices and pools come from DexScreener, no key needed.
const CHAIN = 'robinhood';
const RPC = process.env.ROBINHOOD_RPC_URL || 'https://rpc.mainnet.chain.robinhood.com';
const EXPLORER = 'https://robinhoodchain.blockscout.com';
// Official $SNRL contract on Robinhood Chain, launched on Pons on 26 Dec 2026. SNRL_CA in Vercel can override it.
const SNRL = (String(process.env.SNRL_CA || '').trim().match(/^0x[0-9a-fA-F]{40}$/) || ['0xe22b99ee3311d8a718abf6281ce296b3a81a6b29'])[0].toLowerCase();
// The Pons V2 bonding curve $SNRL trades on until it graduates into a Uniswap pool.
const SNRL_CURVE = { token: '0xe22b99ee3311d8a718abf6281ce296b3a81a6b29', address: '0x5a88da6d7cfc2ec82a3e7a28b6d74e0ad3d8b434', virtualEth: 1.68, supply: 1e9, targetEth: 4.2, launchedAt: Date.UTC(2026, 11, 26, 10, 20) };
const WETH_MAINNET = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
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
// Price while $SNRL is still on the curve (no pool on DexScreener yet). Pons prices it with a constant product:
// ETH side = 1.68 virtual ETH + ETH raised, token side = tokens left on the curve. Null once it has graduated.
async function curve(token) {
  const c = SNRL_CURVE;
  if (!same(token, c.token)) return null;
  // GeckoTerminal already follows the curve as a pool: volume, buys and sells, price change
  const stats = getJSON(`https://api.geckoterminal.com/api/v2/networks/${CHAIN}/pools/${c.address}`, {}, 5000).then(j => j.data.attributes).catch(() => null);
  const [raw, eth] = await Promise.all([
    rpc('eth_call', [{ to: c.token, data: '0x70a08231' + c.address.slice(2).padStart(64, '0') }, 'latest']),
    getJSON(`https://api.dexscreener.com/tokens/v1/ethereum/${WETH_MAINNET}`),
  ]);
  const left = Number(BigInt(raw && raw !== '0x' ? raw : '0x0') / 10n ** 12n) / 1e6;
  const usd = num((Array.isArray(eth) ? eth : []).filter(p => same(p.baseToken && p.baseToken.address, WETH_MAINNET)).sort((a, b) => liq(b) - liq(a))[0]?.priceUsd);
  const x = c.virtualEth * c.supply / left, raised = x - c.virtualEth;
  if (!(left > 0) || !(usd > 0) || raised >= c.targetEth * 0.999) return null;
  const priceNative = x / left, priceUsd = priceNative * usd, g = await stats;
  const pick = o => o && Object.fromEntries(['m5', 'h1', 'h6', 'h24'].map(k => [k, num(o[k])]));
  const opened = Date.now() - c.launchedAt < 864e5 ? { h24: (priceNative / (c.virtualEth / c.supply) - 1) * 100 } : null;
  return {
    chain: CHAIN, pair: c.address, url: 'https://ponsfamily.com/launchpad/' + c.token, dex: 'pons-curve', base: { address: c.token, name: 'Sonarline', symbol: 'SNRL' }, quote: { symbol: 'ETH' },
    priceUsd: String(priceUsd), priceNative: String(priceNative), marketCap: priceUsd * c.supply, fdv: priceUsd * c.supply, createdAt: c.launchedAt,
    // without GeckoTerminal, the launch-day change is the one since the opening price, in ETH
    priceChange: g ? pick(g.price_change_percentage) : opened, volume: g ? pick(g.volume_usd) : null, txns: g ? g.transactions : null,
    curve: { address: c.address, raisedEth: raised, targetEth: c.targetEth, progressPct: raised / c.targetEth * 100 }, updated: new Date().toISOString(),
  };
}
const shape = p => ({
  chain: CHAIN, pair: p.pairAddress, url: p.url, dex: p.dexId, base: p.baseToken, quote: p.quoteToken,
  priceUsd: p.priceUsd, priceNative: p.priceNative, marketCap: p.marketCap, fdv: p.fdv, liquidityUsd: p.liquidity?.usd,
  volume: p.volume, txns: p.txns, priceChange: p.priceChange, createdAt: p.pairCreatedAt,
  image: p.info?.imageUrl, websites: p.info?.websites || [], socials: p.info?.socials || [], updated: new Date().toISOString(),
});
module.exports = { SNRL_CURVE, CHAIN, RPC, EXPLORER, SNRL, num, getJSON, pools, best, curve, rpc, shape, liq };
