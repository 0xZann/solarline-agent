// Sonarline Agent: latest trades for one pool, from GeckoTerminal (no API key).
// GET /api/trades?chain=base|robinhood|elysium|bsc&pair=<pool address or id>
const NETS = { base: ['base'], bsc: ['bsc'], robinhood: ['robinhood', 'robinhood-chain'], elysium: ['elysium', 'kinetiq-elysium'] };
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

module.exports = async (req, res) => {
  const chain = String(req.query?.chain || '').toLowerCase();
  const pair = String(req.query?.pair || '');
  if (!NETS[chain] || !/^0x[0-9a-fA-F]{40}([0-9a-fA-F]{24})?$/.test(pair)) return res.status(400).json({ error: 'bad_request' });
  for (const net of NETS[chain]) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    try {
      const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/${net}/pools/${pair}/trades`, { headers: { accept: 'application/json' }, signal: ctl.signal });
      if (!r.ok) continue;
      const j = await r.json();
      const trades = (j.data || []).slice(0, 40).map(x => {
        const a = x.attributes || {}; const buy = a.kind === 'buy';
        return {
          kind: buy ? 'buy' : 'sell',
          time: a.block_timestamp,
          usd: num(a.volume_in_usd),
          amount: num(buy ? a.to_token_amount : a.from_token_amount),
          price: num(buy ? a.price_to_in_usd : a.price_from_in_usd),
          maker: a.tx_from_address || '',
          tx: a.tx_hash || '',
        };
      });
      res.setHeader('Cache-Control', 'public, s-maxage=8, stale-while-revalidate=20');
      return res.status(200).json({ chain, pair, network: net, trades, updated: new Date().toISOString() });
    } catch (e) { /* try next id */ } finally { clearTimeout(t); }
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(502).json({ error: 'upstream_unavailable' });
};
