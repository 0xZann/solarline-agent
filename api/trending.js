// Sonarline Agent: live trending tokens on Base (no API key needed).
// GET /api/trending?chain=base
// 1) GeckoTerminal trending pools for the chain  2) fallback: DexScreener live numbers for a known pair list
// Cached at Vercel's edge for 2 minutes so the free upstream limits are never hit.

const CHAINS = { base: { gt: ['base'], ds: 'base' } };
// fallback pair lists (DexScreener pair ids), from the 29 Dec 2026 snapshot
const PAIRS = {
  base: ['0x422df9aa896e883c9cdcbad309c0785b7364a1cf','0xc5de7f0514e7531dea5d71a30597c4cf131f533a','0x4760b87bd7d5babeab498987b94541f00ce8f04d','0x9331f571f79d1e186a095c93756b5680a43932ac','0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec'],
};
const SKIP = new Set(['WETH','ETH','WBNB','BNB','USDC','USDT','USDBC','EURC','WHYPE','HYPE','DAI','USDE','USD1','FDUSD','CBBTC','WBTC','BTCB']);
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
          img: okImg(t.image_url), name: t.name || sym, symbol: sym,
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
