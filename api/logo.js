// Sonarline: token logos served from our own domain, because some networks block the original image hosts.
// GET /api/logo?a=<token> -> token image (DexScreener, then GeckoTerminal)
const MAX = 400000;
async function grab(url) {
  try {
    const r = await fetch(url, { headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 SonarlineAgent/1.0' }, signal: AbortSignal.timeout(6000) });
    const type = String(r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return null;
    const body = Buffer.from(await r.arrayBuffer());
    return body.length > 100 && body.length < MAX ? { type, body } : null;
  } catch { return null; }
}
async function gecko(a) {
  try {
    const r = await fetch('https://api.geckoterminal.com/api/v2/networks/base/tokens/' + a, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    const u = new URL((await r.json()).data.attributes.image_url);
    return u.protocol === 'https:' && /(^|\.)(coingecko\.com|geckoterminal\.com)$/.test(u.hostname) ? grab(u.href) : null;
  } catch { return null; }
}
module.exports = async (req, res) => {
  const a = String(req.query?.a || '').toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return res.status(400).json({ error: 'bad_request' });
  const out = await grab(`https://dd.dexscreener.com/ds-data/tokens/base/${a}.png`) || await gecko(a);
  if (!out) { res.setHeader('Cache-Control', 'public, s-maxage=3600'); return res.status(404).json({ error: 'no_logo' }); }
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', out.type);
  return res.status(200).send(out.body);
};
