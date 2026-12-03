// Sonarline Agent: live stats for one token pair, from DexScreener (no API key).
// GET /api/token?chain=base|robinhood|elysium|bsc&pair=<pair address or pool id>
const CHAINS = new Set(['base', 'robinhood', 'elysium', 'bsc']);

module.exports = async (req, res) => {
  const chain = String(req.query?.chain || '').toLowerCase();
  const pair = String(req.query?.pair || '');
  if (!CHAINS.has(chain) || !/^0x[0-9a-fA-F]{40}([0-9a-fA-F]{24})?$/.test(pair)) return res.status(400).json({ error: 'bad_request' });
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(`https://api.dexscreener.com/latest/dex/pairs/${chain}/${pair}`, { headers: { accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    const j = await r.json();
    const p = (Array.isArray(j.pairs) && j.pairs[0]) || j.pair;
    if (!p) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'not_found' }); }
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=30');
    return res.status(200).json({
      chain, pair: p.pairAddress, url: p.url, dex: p.dexId,
      base: p.baseToken, quote: p.quoteToken,
      priceUsd: p.priceUsd, priceNative: p.priceNative,
      marketCap: p.marketCap, fdv: p.fdv, liquidityUsd: p.liquidity?.usd,
      volume: p.volume, txns: p.txns, priceChange: p.priceChange,
      createdAt: p.pairCreatedAt,
      image: p.info?.imageUrl, websites: p.info?.websites || [], socials: p.info?.socials || [],
      updated: new Date().toISOString(),
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'upstream_unavailable' });
  } finally { clearTimeout(t); }
};
