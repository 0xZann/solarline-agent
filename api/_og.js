// Sonarline: 1200x630 share image for one Robinhood Chain token, drawn without dependencies.
// Served by api/preview.js: GET /api/preview?image=1&pair=<pool>
const zlib = require('zlib');
const run = require('./_run');
const token = require('./token'), safety = require('./safety');
const A = require('./_ogdata');
const W = 1200, H = 630;
let bg, gl;

function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }
function chunk(t, d) { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; }
function png(px) {
  const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const clean = s => String(s || '').replace(/[^\x20-\x7e·]/g, '').trim();
const width = (s, z) => [...s].reduce((w, c) => w + (A.meta[z][c] || A.meta[z][' '])[0], 0);
const fit = (s, z, max) => { if (width(s, z) <= max) return s; while (s && width(s + '...', z) > max) s = s.slice(0, -1); return s + '...'; };
function text(px, s, z, x, y, col) {
  for (const c of s) {
    const [adv, ox, oy, w, h, o] = A.meta[z][c] || A.meta[z][' '];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = gl[o + j * w + i]; if (!a) continue; const X = x + ox + i, Y = y + oy + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const p = (Y * W + X) * 3; for (let k = 0; k < 3; k++) px[p + k] += (col[k] - px[p + k]) * a / 255;
    }
    x += adv;
  }
  return x;
}
function dot(px, cx, cy, r, col) { for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) { const a = Math.max(0, Math.min(1, r + .5 - Math.hypot(x, y))); const p = ((cy + y) * W + cx + x) * 3; if (a) for (let k = 0; k < 3; k++) px[p + k] += (col[k] - px[p + k]) * a; } }
const money = n => { n = +n; return !(n > 0) ? '-' : n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n); };
const price = n => { n = +n; return !(n > 0) ? '-' : n >= 1 ? '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '$' + n.toFixed(Math.min(14, 2 - Math.floor(Math.log10(n)))); };
const INK = [245, 245, 245], MUTE = [154, 154, 154], UP = [74, 222, 128], DN = [248, 113, 113], WN = [250, 204, 21];

function draw(t, s) {
  if (!bg) { bg = zlib.inflateSync(Buffer.from(A.bg, 'base64')); gl = zlib.inflateSync(Buffer.from(A.glyphs, 'base64')); }
  const px = Buffer.alloc(W * H * 3); for (let i = 0; i < W * H; i++) px[i * 3] = px[i * 3 + 1] = px[i * 3 + 2] = bg[i];
  text(px, 'Sonarline', 'sm', 156, 99, INK);
  const sym = '$' + (clean(t.base && t.base.symbol).replace(/^\$/, '') || 'TOKEN'), z = ['xl', 'lg', 'md'].find(k => width(sym, k) <= 640) || 'md';
  text(px, fit(sym, z, 640), z, 72, 262, INK);
  text(px, fit(clean(t.base && t.base.name) + ' on Robinhood Chain', 'xs', 620), 'xs', 76, 312, MUTE);
  const x = text(px, price(t.priceUsd), 'md', 74, 402, INK), ch = t.priceChange && Number(t.priceChange.h24);
  if (Number.isFinite(ch)) text(px, (ch >= 0 ? '+' : '') + ch.toFixed(1) + '% 24h', 'sm', x + 24, 400, ch >= 0 ? UP : DN);
  [['Market cap', money(t.marketCap || t.fdv)], t.curve ? ['Curve filled', t.curve.progressPct.toFixed(1) + '%'] : ['Liquidity', money(t.liquidityUsd)], ['Volume 24h', money(t.volume && t.volume.h24)]].forEach(([l, v], i) => { text(px, l, 'xs', 76 + i * 200, 462, MUTE); text(px, v, 'sm', 76 + i * 200, 502, INK); });
  let cx = 86; const y = 566;
  if (s) for (const [n, w, c] of [[s.summary.risk, 'red', DN], [s.summary.warn, 'yellow', WN], [s.summary.ok, 'green', UP]]) { dot(px, cx, y - 9, 8, c); cx = text(px, `${n} ${w}`, 'xs', cx + 20, y, INK) + 36; }
  text(px, s ? 'Red-flag check' : 'sonarline.fun', 'xs', s ? cx : 76, y, MUTE);
  return png(px);
}
module.exports = async (req, res) => {
  const pair = String(req.query?.pair || '');
  const t = await run(token, { chain: 'robinhood', pair });
  if (!t) { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Location', '/thumb-hood.png'); return res.status(302).end(); }
  const s = t.base && t.base.address ? await run(safety, { address: t.base.address }) : null;
  res.setHeader('Content-Type', 'image/png'); res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  return res.status(200).send(draw(t, s));
};
module.exports.draw = draw;
