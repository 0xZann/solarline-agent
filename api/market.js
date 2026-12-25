// Sonarline Agent: Robinhood Chain market lists from GeckoTerminal (no API key needed).
// GET /api/market?chain=hood&list=trending|new|volume[&q=search]
// Cached at Vercel's edge for 40 seconds so the free upstream limits are never hit.

const CHAINS = { hood: { gt: ['robinhood'], ds: 'robinhood' } };
const SKIP = new Set(['WETH','ETH','WBNB','BNB','USDC','USDT','USDG','WHYPE','HYPE','DAI','USDE','USD1','FDUSD','CBBTC','WBTC','BTCB']);
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const okImg = u => typeof u === 'string' && /^https:\/\//.test(u) && !/missing/.test(u) ? u : null;

// Robinhood stock tokens that CoinGecko lists get the company logo and a clean name
const STOCK = / • Robinhood Token$/;
const stockImg = (t, sym, img) => img && STOCK.test(t.name || '') && /^[A-Za-z][A-Za-z.]{0,6}$/.test(sym) && t.address ? `https://sonarline.fun/api/logo?a=${t.address.toLowerCase()}&s=${encodeURIComponent(sym.toUpperCase())}` : img;
// fake volume: copies of big tokens show huge numbers with no liquidity and no CoinGecko listing
const isFake = t => t.liq < 1000 || t.liq > 5e8 || (!t.img && (t.vol > 5e6 || t.mcap > 2e7 || t.vol > t.liq * 200));

async function getJSON(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'SonarlineAgent/1.0' }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function shape(j, c, search, list) {
  const toks = new Map((j.included || []).filter(x => x.type === 'token').map(x => [x.id, x.attributes || {}]));
  const seen = new Set(); const out = [];
  for (const p of j.data || []) {
    const a = p.attributes || {}; const tid = p.relationships?.base_token?.data?.id; const t = toks.get(tid) || {};
    const sym = String(t.symbol || (a.name || '').split(' / ')[0] || '').trim();
    if (!sym || seen.has(tid || sym)) continue;
    if (!search && SKIP.has(sym.toUpperCase())) continue;
    const tok = {
      img: stockImg(t, sym, okImg(t.image_url)), name: (t.name || sym).replace(STOCK, ''), symbol: sym, address: t.address || null,
      price: num(a.base_token_price_usd), mcap: num(a.market_cap_usd) || num(a.fdv_usd),
      vol: num(a.volume_usd?.h24), liq: num(a.reserve_in_usd), chg: num(a.price_change_percentage?.h24),
      created: a.pool_created_at || null, url: `https://dexscreener.com/${c.ds}/${a.address}`,
    };
    if (!/^0x/.test(search || '') && (list === 'new' ? tok.liq > 5e8 || tok.mcap > 2e8 : isFake(tok))) continue;
    seen.add(tid || sym);
    out.push(tok);
    if (out.length >= 30) break;
  }
  return out;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const k = String(q.chain || '').toLowerCase();
  const c = CHAINS[k];
  if (!c) return res.status(400).json({ error: 'unknown_chain' });
  const list = ['trending', 'new', 'volume'].includes(q.list) ? q.list : 'trending';
  const term = String(q.q || '').trim().slice(0, 60);
  let tokens = null;
  for (const net of c.gt) {
    try {
      const url = term
        ? `https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(term)}&network=${net}&include=base_token&page=1`
        : list === 'new'
          ? `https://api.geckoterminal.com/api/v2/networks/${net}/new_pools?include=base_token&page=1`
          : list === 'volume'
            ? `https://api.geckoterminal.com/api/v2/networks/${net}/pools?include=base_token&page=1&sort=h24_volume_usd_desc`
            : `https://api.geckoterminal.com/api/v2/networks/${net}/trending_pools?include=base_token&page=1`;
      const pages = await Promise.all([getJSON(url), ...(term ? [] : list === 'volume' ? [2, 3, 4] : [2]).map(n => getJSON(url.replace('page=1', 'page=' + n)).catch(() => null))]);
      const out = shape({ data: pages.flatMap(j => (j && j.data) || []), included: pages.flatMap(j => (j && j.included) || []) }, c, term, term ? '' : list);
      if (out.length || term) { tokens = out; break; }
    } catch (e) { /* try next network id */ }
  }
  if (!tokens) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  res.setHeader('Cache-Control', 'public, s-maxage=40, stale-while-revalidate=120');
  return res.status(200).json({ chain: k, list: term ? 'search' : list, updated: new Date().toISOString(), source: 'GeckoTerminal', tokens });
};
