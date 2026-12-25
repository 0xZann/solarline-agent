// Sonarline: $SNRL holder perk.
// GET  /api/holder                      -> perk settings
// GET  /api/holder?address=0x...        -> balance check, read-only
// POST /api/holder { address, ts, signature } -> proves the wallet is yours and returns a 24h pass for /api/chat
const { check, MIN_USD, LIMIT, SNRL } = require('./_holder');
const { recover, seal } = require('./_crypto');

const message = (address, ts) => `Sonarline holder check\n\nThis proves the wallet is yours. It is free and sends no transaction.\n\nSite: sonarline.fun\nWallet: ${address}\nTime: ${ts}`;

module.exports = async (req, res) => {
  if (!SNRL && (req.method === 'POST' || req.query?.address)) { res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'not_live' }); }
  if (req.method === 'POST') {
    res.setHeader('Cache-Control', 'no-store');
    let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
    const address = String(b && b.address || '').toLowerCase(), ts = Number(b && b.ts);
    if (!/^0x[0-9a-f]{40}$/.test(address)) return res.status(400).json({ error: 'bad_address' });
    if (!Number.isInteger(ts) || Math.abs(Date.now() - ts) > 5 * 60000) return res.status(400).json({ error: 'expired' });
    if (recover(message(address, ts), b.signature) !== address) return res.status(401).json({ error: 'bad_signature' });
    try {
      const r = await check(address);
      return res.status(200).json({ ...r, pass: r.ok ? seal({ t: 'holder', a: address, exp: Date.now() + 24 * 3600000 }) : '' });
    } catch { return res.status(502).json({ error: 'upstream_unavailable' }); }
  }
  const address = String(req.query?.address || '');
  if (!address) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    return res.status(200).json({ live: !!SNRL, minUsd: MIN_USD, limit: LIMIT });
  }
  try {
    const r = await check(address);
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    return res.status(200).json(r);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    if (e && e.message === 'bad_address') return res.status(400).json({ error: 'bad_address' });
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
};
