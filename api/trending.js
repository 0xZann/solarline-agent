// Sonarline Agent: live trending tokens on Robinhood Chain (no API key needed).
// GET /api/trending?chain=hood
// 1) GeckoTerminal trending pools for the chain  2) fallback: DexScreener live numbers for a known pair list
// Cached at Vercel's edge for 2 minutes so the free upstream limits are never hit.

const CHAINS = { hood: { gt: ['robinhood'], ds: 'robinhood' } };
// fallback pair lists (DexScreener pair ids), from the 3 Dec 2026 snapshot
const PAIRS = {
  hood: ['0x5291cfd042d8a771a510534ee31090bc4f4dc72724871e8f321aecfd12332a9a','0xc4a21f9d6485fc5893dd4a491b320a83daf4da1d','0x4030f646babe7643c33ee0b9a5123e04ee97a8820a26d0d9dec8b0265f31170d','0x5132006c8312109dfbde5fd6364aba8c52bdfb99c75f93e820c599ce5cf2edb0','0xff7b3bd2db34d9ed8160e6dedf1d448777abaa1fa6fc8a31144930a1a656fd92'],
};
const SKIP = new Set(['WETH','ETH','WBNB','BNB','USDC','USDT','USDG','WHYPE','HYPE','DAI','USDE','USD1','FDUSD','CBBTC','WBTC','BTCB']);
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const okImg = u => typeof u === 'string' && /^https:\/\//.test(u) && !/missing/.test(u) ? u : null;

// Robinhood stock tokens that CoinGecko lists get the company logo and a clean name
const STOCK = / • Robinhood Token$/;
const stockImg = (t, sym, img) => img && STOCK.test(t.name || '') && /^[A-Za-z][A-Za-z.]{0,6}$/.test(sym) && t.address ? `https://sonarline.fun/api/logo?a=${t.address.toLowerCase()}&s=${encodeURIComponent(sym.toUpperCase())}` : img;

async function getJSON(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'SonarlineAgent/1.0' }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function fromGecko(c) {
  for (const net of c.gt) {
    try {
      const j = await getJSON(`https://api.geckoterminal.com/api/v2/networks/${net}/trending_pools?include=base_token&page=1`);
      const toks = new Map((j.included || []).filter(x => x.type === 'token').map(x => [x.id, x.attributes || {}]));
      const seen = new Set(); const out = [];
      for (const p of j.data || []) {
        const a = p.attributes || {}; const tid = p.relationships?.base_token?.data?.id; const t = toks.get(tid) || {};
        const sym = String(t.symbol || (a.name || '').split(' / ')[0] || '').trim();
        if (!sym || SKIP.has(sym.toUpperCase()) || seen.has(tid || sym)) continue;
        seen.add(tid || sym);
        out.push({
          img: stockImg(t, sym, okImg(t.image_url)), name: (t.name || sym).replace(STOCK, ''), symbol: sym,
          mcap: num(a.market_cap_usd) || num(a.fdv_usd), vol: num(a.volume_usd?.h24),
          chg: num(a.price_change_percentage?.h24), url: `https://dexscreener.com/${c.ds}/${a.address}`,
        });
        if (out.length >= 10) break;
      }
      if (out.length) return { source: 'GeckoTerminal trending', tokens: out };
    } catch (e) { /* try next id */ }
  }
  return null;
}

async function fromDexScreener(k, c) {
  const j = await getJSON(`https://api.dexscreener.com/latest/dex/pairs/${c.ds}/${PAIRS[k].join(',')}`);
  const pairs = Array.isArray(j.pairs) ? j.pairs : (j.pair ? [j.pair] : []);
  const tokens = PAIRS[k].map(id => pairs.find(p => String(p.pairAddress).toLowerCase() === id.toLowerCase())).filter(Boolean).map(p => ({
    img: okImg(p.info?.imageUrl), name: p.baseToken?.name || p.baseToken?.symbol, symbol: p.baseToken?.symbol,
    mcap: num(p.marketCap) || num(p.fdv), vol: num(p.volume?.h24), chg: num(p.priceChange?.h24), url: p.url || `https://dexscreener.com/${c.ds}/${p.pairAddress}`,
  }));
  if (!tokens.length) throw new Error('empty');
  return { source: 'DexScreener', tokens };
}

module.exports = async (req, res) => {
  const k = String((req.query && req.query.chain) || '').toLowerCase();
  const c = CHAINS[k];
  if (!c) return res.status(400).json({ error: 'unknown_chain' });
  let data = await fromGecko(c);
  if (!data) { try { data = await fromDexScreener(k, c); } catch (e) { data = null; } }
  if (!data) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  res.setHeader('Cache-Control', 'public, s-maxage=40, stale-while-revalidate=120');
  return res.status(200).json({ chain: k, updated: new Date().toISOString(), ...data });
};
