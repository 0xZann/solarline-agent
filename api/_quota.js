// Sonarline: daily question counter. Redis when connected (exact, survives restarts and is shared by all
// instances). Without Redis it takes the highest of an in-memory count and a signed cookie.
const store = require('./_store');
const { seal, open } = require('./_crypto');
const mem = new Map();
const day = () => new Date().toISOString().slice(0, 10);
const COOKIE = 'sl_q';

// who: 'ip|1.2.3.4' or 'w|0x...'. Returns { ok, refund }.
module.exports = async function take(req, res, who, limit, isNew) {
  const k = `q|${who}|${day()}`;
  if (store.ready) {
    try {
      const [q, c] = await store.pipe([[isNew ? 'INCR' : 'GET', k + '|q'], ['INCR', k + '|c'], ['EXPIRE', k + '|q', 90000], ['EXPIRE', k + '|c', 90000]]);
      const over = (isNew && Number(q) > limit) || Number(c) > limit * 5;
      const refund = async () => { if (isNew) await store.cmd('DECR', k + '|q').catch(() => {}); };
      if (over) { await refund(); return { ok: false }; }
      return { ok: true, refund };
    } catch { /* store down: use the fallback below */ }
  }
  const raw = (String(req.headers.cookie || '').match(/(?:^|;\s*)sl_q=([^;]+)/) || [])[1];
  const ck = open(raw), cq = ck && ck.t === 'q' && ck.k === k ? ck : { q: 0, c: 0 };
  const m = mem.get(k) || { q: 0, c: 0 };
  const rec = { q: Math.max(m.q, cq.q), c: Math.max(m.c, cq.c) };
  const save = () => {
    if (mem.size > 5000) mem.clear();
    mem.set(k, rec);
    const v = seal({ t: 'q', k, q: rec.q, c: rec.c, exp: Date.now() + 86400000 });
    if (v) res.setHeader('Set-Cookie', `${COOKIE}=${v}; Path=/api; Max-Age=86400; HttpOnly; Secure; SameSite=Lax`);
  };
  if ((isNew && rec.q >= limit) || rec.c >= limit * 5) return { ok: false };
  if (isNew) rec.q++; rec.c++; save();
  return { ok: true, refund: async () => { if (isNew) { rec.q = Math.max(0, rec.q - 1); save(); } } };
};
