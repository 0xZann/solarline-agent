// Sonarline Agent: server-side proxy to the LI.FI API so the API key never reaches the browser.
// The swap widget calls /api/lifi/<path>; vercel.json rewrites that to /api/lifi?p=<path>.
// Env: LIFI_API_KEY (secret). Without it, calls still go through, just without the key.

const ALLOWED = /^v1\/[a-z0-9/_-]+$/i;

module.exports = async (req, res) => {
  const q = { ...(req.query || {}) };
  const p = String(Array.isArray(q.p) ? q.p.join('/') : q.p || '').replace(/^\/+/, '');
  delete q.p;
  if (!ALLOWED.test(p)) return res.status(400).json({ error: 'bad_path' });
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) (Array.isArray(v) ? v : [v]).forEach(x => qs.append(k, String(x)));
  const url = `https://li.quest/${p}${qs.toString() ? '?' + qs : ''}`;
  const headers = { accept: 'application/json' };
  if (process.env.LIFI_API_KEY) headers['x-lifi-api-key'] = process.env.LIFI_API_KEY;
  for (const h of ['x-lifi-integrator', 'x-lifi-sdk', 'x-lifi-widget']) if (req.headers[h]) headers[h] = req.headers[h];
  let body;
  if (req.method === 'POST') {
    headers['content-type'] = 'application/json';
    body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  } else if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
    const r = await fetch(url, { method: req.method, headers, body, signal: ctl.signal });
    clearTimeout(t);
    const text = await r.text();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(r.status).send(text);
  } catch (e) {
    return res.status(502).json({ error: 'upstream_unavailable' });
  }
};
