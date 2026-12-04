// Sonarline Agent: market lists per chain from GeckoTerminal (no API key needed).
// GET /api/market?chain=base|hood|ely|bnb&list=trending|new|volume[&q=search]
// Cached at Vercel's edge for 40 seconds so the free upstream limits are never hit.

const CHAINS = {
  base: { gt: ['base'], ds: 'base' },
  hood: { gt: ['robinhood', 'robinhood-chain'], ds: 'robinhood' },
  ely:  { gt: ['elysium', 'kinetiq-elysium'], ds: 'elysium' },
  bnb:  { gt: ['bsc'], ds: 'bsc' },
};
const SKIP = new Set(['WETH','ETH','WBNB','BNB','USDC','USDT','USDG','WHYPE','HYPE','DAI','USDE','USD1','FDUSD','CBBTC','WBTC','BTCB']);
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const okImg = u => typeof u === 'string' && /^https:\/\//.test(u) && !/missing/.test(u) ? u : null;

async function getJSON(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'SonarlineAgent/1.0' }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function shape(j, c, keepStables) {
  const toks = new Map((j.included || []).filter(x => x.type === 'token').map(x => [x.id, x.attributes || {}]));
  const seen = new Set(); const out = [];
  for (const p of j.data || []) {
    const a = p.attributes || {}; const tid = p.relationships?.base_token?.data?.id; const t = toks.get(tid) || {};
    const sym = String(t.symbol || (a.name || '').split(' / ')[0] || '').trim();
    if (!sym || seen.has(tid || sym)) continue;
    if (!keepStables && SKIP.has(sym.toUpperCase())) continue;
    seen.add(tid || sym);
    out.push({
      img: okImg(t.image_url), name: t.name || sym, symbol: sym, address: t.address || null,
      price: num(a.base_token_price_usd), mcap: num(a.market_cap_usd) || num(a.fdv_usd),
      vol: num(a.volume_usd?.h24), liq: num(a.reserve_in_usd), chg: num(a.price_change_percentage?.h24),
      created: a.pool_created_at || null, url: `https://dexscreener.com/${c.ds}/${a.address}`,
    });
    if (out.length >= 25) break;
  }
  return out;
}

// Elysium: Montra public API (https://montramarkets.xyz/docs/api), no key, read-only.
async function montra(list, term) {
  const sort = { trending: 'trending', new: 'new', volume: 'volume' }[list] || 'trending';
  const url = term
    ? `https://api.montramarkets.xyz/api/tokens?search=${encodeURIComponent(term)}&limit=25`
    : `https://api.montramarkets.xyz/api/tokens?sort=${sort}&limit=${sort === 'volume' ? 60 : 30}`;
  const j = await getJSON(url);
  return (j.tokens || []).map(t => ({
    img: okImg(t.imageUrl), name: t.name || t.symbol, symbol: t.symbol, address: t.address || null,
    price: num(t.priceUsd), mcap: num(t.marketCapUsd), vol: num(t.volume24hUsd), liq: null, holders: Number.isFinite(+t.holders) ? +t.holders : null,
    chg: num(t.change24hPct), created: t.launchedAt ? new Date(t.launchedAt).toISOString() : null,
    official: t.montra === 'official', url: /^0x[0-9a-fA-F]{64}$/.test(t.poolId || '') ? `https://dexscreener.com/elysium/${t.poolId}` : `https://montramarkets.xyz/token/${t.address}`,
  }));
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const k = String(q.chain || '').toLowerCase();
  const c = CHAINS[k];
  if (!c) return res.status(400).json({ error: 'unknown_chain' });
  const list = ['trending', 'new', 'volume'].includes(q.list) ? q.list : 'trending';
  const term = String(q.q || '').trim().slice(0, 60);
  let tokens = null;
  if (k === 'ely') {
    try {
      const out = await montra(list, term);
      res.setHeader('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=60');
      return res.status(200).json({ chain: k, list: term ? 'search' : list, updated: new Date().toISOString(), source: 'Montra', tokens: out });
    } catch (e) { /* fall back to GeckoTerminal below */ }
  }
  for (const net of c.gt) {
    try {
      const url = term
        ? `https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(term)}&network=${net}&include=base_token&page=1`
        : list === 'new'
          ? `https://api.geckoterminal.com/api/v2/networks/${net}/new_pools?include=base_token&page=1`
          : list === 'volume'
            ? `https://api.geckoterminal.com/api/v2/networks/${net}/pools?include=base_token&page=1&sort=h24_volume_usd_desc`
            : `https://api.geckoterminal.com/api/v2/networks/${net}/trending_pools?include=base_token&page=1`;
      const out = shape(await getJSON(url), c, !!term);
      if (out.length || term) { tokens = out; break; }
    } catch (e) { /* try next network id */ }
  }
  if (!tokens) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  res.setHeader('Cache-Control', 'public, s-maxage=40, stale-while-revalidate=120');
  return res.status(200).json({ chain: k, list: term ? 'search' : list, updated: new Date().toISOString(), source: 'GeckoTerminal', tokens });
};
