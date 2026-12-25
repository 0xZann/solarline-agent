// Sonarline: token logos served from our own domain, because some networks block the original image hosts.
// GET /api/logo?a=<token>          -> token image (DexScreener, Robinhood token list, GeckoTerminal)
// GET /api/logo?a=<token>&s=NVDA   -> company logo for a Robinhood stock token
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
    const r = await fetch('https://api.geckoterminal.com/api/v2/networks/robinhood/tokens/' + a, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    const u = new URL((await r.json()).data.attributes.image_url);
    return u.protocol === 'https:' && /(^|\.)(coingecko\.com|geckoterminal\.com)$/.test(u.hostname) ? grab(u.href) : null;
  } catch { return null; }
}
module.exports = async (req, res) => {
  const a = String(req.query?.a || '').toLowerCase(), s = String(req.query?.s || '').toUpperCase();
  if (!/^0x[0-9a-f]{40}$/.test(a) || (s && !/^[A-Z][A-Z.]{0,6}$/.test(s))) return res.status(400).json({ error: 'bad_request' });
  const hood = () => grab(`https://cdn.robinhood.com/ncw_assets/logos/${a}.png`);
  const stock = s ? await grab(`https://financialmodelingprep.com/image-stock/${s}.png`) : null;
  const out = stock || (s ? await hood() : await grab(`https://dd.dexscreener.com/ds-data/tokens/robinhood/${a}.png`) || await hood() || await gecko(a));
  if (!out) { res.setHeader('Cache-Control', 'public, s-maxage=3600'); return res.status(404).json({ error: 'no_logo' }); }
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!stock) { res.setHeader('Content-Type', out.type); return res.status(200).send(out.body); }
  // company logos are often transparent: put them on a white plate
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:");
  return res.status(200).send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="#fff"/><image x="17" y="17" width="66" height="66" href="data:${out.type};base64,${out.body.toString('base64')}"/></svg>`);
};
