// Sonarline Agent: latest trades for one pool, from GeckoTerminal (no API key).
// GET /api/trades?chain=robinhood&pair=<pool address or id>
// GET /api/trades?chain=robinhood&pair=...&candles=1m|15m|1h   -> price candles [time, open, high, low, close, volume in USD], oldest first
const STEP = { '1m': ['minute', 1], '15m': ['minute', 15], '1h': ['hour', 1] };
const NETS = { robinhood: ['robinhood'] };
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

module.exports = async (req, res) => {
  const chain = String(req.query?.chain || '').toLowerCase();
  const pair = String(req.query?.pair || '');
  if (!NETS[chain] || !/^0x[0-9a-fA-F]{40}([0-9a-fA-F]{24})?$/.test(pair)) return res.status(400).json({ error: 'bad_request' });
  const step = STEP[String(req.query?.candles || '')];
  if (step) {
    try {
      const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/${NETS[chain][0]}/pools/${pair}/ohlcv/${step[0]}?aggregate=${step[1]}&limit=500`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(7000) });
      if (!r.ok) throw new Error('status ' + r.status);
      const candles = ((await r.json()).data.attributes.ohlcv_list || []).map(c => c.map(num)).filter(c => c.length === 6 && c[0] > 0 && c[4] > 0).sort((a, b) => a[0] - b[0]);
      res.setHeader('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=60');
      return res.status(200).json({ chain, pair, candles, updated: new Date().toISOString() });
    } catch { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  }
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
