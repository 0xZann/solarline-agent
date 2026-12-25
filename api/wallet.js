// Sonarline: public activity of one Robinhood Chain wallet. Read-only, no key.
// GET /api/wallet?address=0x...   Balances and transfers: Blockscout. Prices: DexScreener.
const { EXPLORER, num, getJSON, best, liq } = require('./_dex');
const units = (v, d) => { const n = Number(v || 0) / 10 ** (Number.isFinite(+d) && d !== null && d !== '' ? +d : 18); return Number.isFinite(n) ? n : 0; };
const addr = t => String(t && (t.address_hash || t.address) || '').toLowerCase();
const img = u => typeof u === 'string' && /^https:\/\//.test(u) ? u : null;

module.exports = async (req, res) => {
  const a = String(req.query?.address || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return res.status(400).json({ error: 'bad_address' });
  const B = `${EXPLORER}/api/v2/addresses/${a}`;
  const [info, toks, tr, cnt] = await Promise.all([
    getJSON(B).catch(() => null), getJSON(B + '/tokens?type=ERC-20').catch(() => null),
    getJSON(B + '/token-transfers?type=ERC-20').catch(() => null), getJSON(B + '/counters').catch(() => null),
  ]);
  if (!toks && !tr) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  const items = (toks && toks.items || []).filter(x => addr(x.token));
  const px = await best(items.map(x => addr(x.token)));
  const all = items.map(x => {
    const t = x.token, k = addr(t), p = px.get(k), amount = units(x.value, t.decimals), listed = p && liq(p) >= 1000;
    const price = listed ? num(p.priceUsd) : num(t.exchange_rate), sup = units(t.total_supply, t.decimals);
    return { address: k, symbol: t.symbol, name: t.name, img: img(p?.info?.imageUrl) || img(t.icon_url), pool: p ? p.pairAddress : null, amount,
      valueUsd: price != null ? amount * price : null, pct: sup ? amount / sup * 100 : null, change24hPct: p ? num(p.priceChange?.h24) : null };
  });
  const holdings = all.filter(x => x.valueUsd != null).sort((x, y) => y.valueUsd - x.valueUsd);
  const eth = info ? units(info.coin_balance, 18) : null, ethUsd = info && num(info.exchange_rate) != null ? eth * num(info.exchange_rate) : null;
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
  return res.status(200).json({
    address: a, isContract: !!(info && info.is_contract), eth, ethUsd,
    holdings: toks ? holdings.slice(0, 20) : null,
    holdingsTotal: toks ? all.length : null, unpriced: all.length - holdings.length, partial: !!(toks && toks.next_page_params),
    valueUsd: toks ? holdings.reduce((s, x) => s + x.valueUsd, 0) + (ethUsd || 0) : null,
    transactions: cnt ? num(cnt.transactions_count) : null, tokenTransfers: cnt ? num(cnt.token_transfers_count) : null,
    transfers: tr ? (tr.items || []).slice(0, 20).map(x => ({
      kind: String(x.to && x.to.hash).toLowerCase() === a ? 'in' : 'out', time: Date.parse(x.timestamp) || null, symbol: x.token && x.token.symbol, token: addr(x.token),
      amount: units(x.total && x.total.value, x.total && x.total.decimals), tx: x.transaction_hash || x.tx_hash || null,
    })) : null,
    not_covered: ['profit and loss', 'who owns the wallet'],
    source: 'Blockscout, DexScreener', updated: new Date().toISOString(),
  });
};
