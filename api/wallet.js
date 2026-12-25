// Sonarline: public activity of one Elysium wallet, from Montra. Read-only, no key.
// GET /api/wallet?address=0x...
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const units = (v, d) => { try { return Number(BigInt(String(v || '0'))) / 10 ** d; } catch { return 0; } };
const img = u => typeof u === 'string' && /^https:\/\//.test(u) ? u : null;
const BASE = 'https://api.montramarkets.xyz/api/wallets/';

async function getJSON(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: { accept: 'application/json' }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

module.exports = async (req, res) => {
  const a = String(req.query?.address || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return res.status(400).json({ error: 'bad_address' });
  const [h, p, t] = await Promise.all([
    getJSON(BASE + a + '/holdings?limit=50').catch(() => null),
    getJSON(BASE + a + '/trading?period=30d').catch(() => null),
    getJSON(BASE + a + '/trades?limit=20').catch(() => null),
  ]);
  if (!h && !p && !t) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  const holdings = h ? (h.holdings || []).map(x => ({
    address: x.address, symbol: x.symbol, name: x.name, img: img(x.imageUrl), pool: x.poolId || null,
    valueUsd: num(x.valueUsd), pct: (() => { const s = units(x.supply, 0); return s ? units(x.balance, 0) / s * 100 : null; })(), change24hPct: num(x.change24hPct),
    created: String(x.creator || '').toLowerCase() === a,
  })).sort((x, y) => (y.valueUsd || 0) - (x.valueUsd || 0)) : null;
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
  return res.status(200).json({
    address: a,
    holdings: holdings && holdings.slice(0, 20),
    holdingsTotal: h ? h.total ?? holdings.length : null,
    valueUsd: holdings && holdings.reduce((s, x) => s + (x.valueUsd || 0), 0),
    valuePartial: !!(h && h.pages > 1),
    trading30d: p ? {
      trades: num(p.trades), buys: num(p.buys), sells: num(p.sells), tokens: num(p.tokensTotal), volumeUsd: num(p.volumeUsd),
      realisedUsd: num(p.realisedUsd), unrealisedUsd: num(p.unrealisedUsd), stillCounting: p.counting === true,
      top: (p.tokens || []).slice(0, 8).map(x => ({ address: x.token?.address, symbol: x.token?.symbol, buys: x.buys, sells: x.sells, volumeUsd: num(x.volumeUsd), realisedUsd: num(x.realisedUsd), unrealisedUsd: num(x.unrealisedUsd) })),
    } : null,
    trades: t ? (t.trades || []).map(x => ({
      kind: x.isBuy ? 'buy' : 'sell', time: x.t, symbol: x.symbol, token: x.token, tx: x.txHash,
      usd: x.quote && num(x.quote.usd) != null ? units(x.quoteAmount, x.quote.decimals ?? 18) * x.quote.usd : null,
    })) : null,
    source: 'Montra', updated: new Date().toISOString(),
  });
};
