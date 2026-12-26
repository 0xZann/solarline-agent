// Sonarline: live stats for one Robinhood Chain pool, from DexScreener (no API key).
// GET /api/token?pair=<pool address or id>   or   /api/token?address=<token contract> (deepest pool)
const { CHAIN, SNRL_CURVE, getJSON, pools, curve, shape } = require('./_dex');

module.exports = async (req, res) => {
  // the $SNRL curve address opens the token itself, so its page keeps working after it moves to a pool
  const q = req.query || {}, onCurve = String(q.pair || '').toLowerCase() === SNRL_CURVE.address, pair = onCurve ? '' : String(q.pair || ''), address = onCurve ? SNRL_CURVE.token : String(q.address || '');
  if ((q.chain && q.chain !== CHAIN) || !(/^0x[0-9a-fA-F]{40}([0-9a-fA-F]{24})?$/.test(pair) || /^0x[0-9a-fA-F]{40}$/.test(address))) return res.status(400).json({ error: 'bad_request' });
  try {
    let p;
    if (address) p = (await pools(address))[0];
    else { const j = await getJSON(`https://api.dexscreener.com/latest/dex/pairs/${CHAIN}/${pair}`); p = (Array.isArray(j.pairs) && j.pairs[0]) || j.pair; }
    if (!p && address) { const c = await curve(address); if (c) { res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=30'); return res.status(200).json(c); } }
    if (!p) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'not_found' }); }
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=30');
    return res.status(200).json(shape(p));
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
};
