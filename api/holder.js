// Sonarline: is this wallet a $SNRL holder? Read-only, no signature.
// GET /api/holder?address=0x...
const { check, MIN_USD, LIMIT } = require('./_holder');

module.exports = async (req, res) => {
  const address = String(req.query?.address || '');
  if (!address) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    return res.status(200).json({ minUsd: MIN_USD, limit: LIMIT });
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
