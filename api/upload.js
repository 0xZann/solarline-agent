// Sonarline Agent: upload a token image to IPFS through Pinata.
// Needs PINATA_JWT in Vercel > Settings > Environment Variables.
// POST JSON { image: "data:image/webp;base64,..." }  ->  { cid, uri: "ipfs://<cid>", url }
const MAX = 1.5 * 1024 * 1024; // bytes after decoding; the site resizes images to 512x512 first
const hits = new Map();
const day = () => new Date().toISOString().slice(0, 10);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return res.status(500).json({ error: 'not_configured' });

  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();
  const k = ip + '|' + day(); const n = (hits.get(k) || 0) + 1;
  if (n > 20) return res.status(429).json({ error: 'daily_limit' });
  hits.set(k, n); if (hits.size > 5000) hits.clear();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const m = body && typeof body.image === 'string' && body.image.match(/^data:(image\/(png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return res.status(400).json({ error: 'bad_image' });
  const buf = Buffer.from(m[3], 'base64');
  if (!buf.length || buf.length > MAX) return res.status(413).json({ error: 'too_large' });

  try {
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type: m[1] }), 'token.' + (m[2] === 'jpeg' ? 'jpg' : m[2]));
    fd.append('network', 'public');
    const r = await fetch('https://uploads.pinata.cloud/v3/files', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body: fd });
    const j = await r.json().catch(() => ({}));
    const cid = j && j.data && j.data.cid;
    if (!r.ok || !cid) return res.status(502).json({ error: 'upload_failed' });
    return res.status(200).json({ cid, uri: 'ipfs://' + cid, url: 'https://ipfs.io/ipfs/' + cid });
  } catch (e) {
    return res.status(502).json({ error: 'upload_failed' });
  }
};
