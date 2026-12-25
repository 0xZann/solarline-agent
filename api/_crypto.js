// Sonarline: wallet signature check and signed tokens, no dependencies.
// recover() reads the signer of a personal_sign message (EIP-191). seal()/open() make tamper-proof tokens.
const { createHmac, createHash, timingSafeEqual } = require('crypto');

/* keccak-256 */
const M64 = (1n << 64n) - 1n;
const RC = [], ROT = [], PI = [];
{ let x = 1, y = 0, r = 1;
  for (let i = 0; i < 24; i++) {
    [x, y] = [y, (2 * x + 3 * y) % 5]; PI.push(x + 5 * y); ROT.push(BigInt((((i + 1) * (i + 2)) / 2) % 64));
    let c = 0n; for (let j = 0; j < 7; j++) { r = ((r << 1) ^ ((r >> 7) * 0x71)) % 256; if (r & 2) c ^= 1n << ((1n << BigInt(j)) - 1n); } RC.push(c);
  } }
const rotl = (v, n) => n ? ((v << n) | (v >> (64n - n))) & M64 : v;
function keccak256(buf) {
  const rate = 136, s = new Array(25).fill(0n);
  const p = Buffer.alloc((Math.floor(buf.length / rate) + 1) * rate); buf.copy(p); p[buf.length] ^= 1; p[p.length - 1] ^= 0x80;
  for (let o = 0; o < p.length; o += rate) {
    for (let i = 0; i < rate / 8; i++) s[i] ^= p.readBigUInt64LE(o + i * 8);
    for (let k = 0; k < 24; k++) {
      const c = [0, 1, 2, 3, 4].map(i => s[i] ^ s[i + 5] ^ s[i + 10] ^ s[i + 15] ^ s[i + 20]);
      for (let i = 0; i < 5; i++) { const d = c[(i + 4) % 5] ^ rotl(c[(i + 1) % 5], 1n); for (let j = 0; j < 25; j += 5) s[i + j] ^= d; }
      let t = s[1]; for (let i = 0; i < 24; i++) { const n = PI[i], b = s[n]; s[n] = rotl(t, ROT[i]); t = b; }
      for (let j = 0; j < 25; j += 5) { const a = s.slice(j, j + 5); for (let i = 0; i < 5; i++) s[j + i] = a[i] ^ (~a[(i + 1) % 5] & M64 & a[(i + 2) % 5]); }
      s[0] ^= RC[k];
    }
  }
  const out = Buffer.alloc(32); for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8); return out;
}

/* secp256k1 */
const P = (1n << 256n) - (1n << 32n) - 977n;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => ((a % m) + m) % m;
function inv(a, m) { let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return mod(s0, m); }
function pow(b, e, m) { let r = 1n; b = mod(b, m); while (e) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
function add(a, b) {
  if (!a) return b; if (!b) return a;
  if (a[0] === b[0] && mod(a[1] + b[1], P) === 0n) return null;
  const l = a[0] === b[0] ? 3n * a[0] * a[0] * inv(2n * a[1], P) : (b[1] - a[1]) * inv(b[0] - a[0], P);
  const x = mod(l * l - a[0] - b[0], P); return [x, mod(l * (a[0] - x) - a[1], P)];
}
function mul(p, k) { let r = null; k = mod(k, N); while (k) { if (k & 1n) r = add(r, p); p = add(p, p); k >>= 1n; } return r; }
const b32 = n => Buffer.from(n.toString(16).padStart(64, '0'), 'hex');
const toAddress = q => '0x' + keccak256(Buffer.concat([b32(q[0]), b32(q[1])])).subarray(12).toString('hex');
const hashMessage = msg => { const m = Buffer.from(msg, 'utf8'); return keccak256(Buffer.concat([Buffer.from('\x19Ethereum Signed Message:\n' + m.length), m])); };

function recover(msg, sig) {
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig || '')) return null;
  const r = BigInt('0x' + sig.slice(2, 66)), s = BigInt('0x' + sig.slice(66, 130));
  let v = parseInt(sig.slice(130), 16); if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) return null;
  if (r <= 0n || r >= N || s <= 0n || s > N / 2n) return null;
  const y2 = mod(r * r * r + 7n, P); let y = pow(y2, (P + 1n) / 4n, P);
  if (y * y % P !== y2) return null;
  if ((y & 1n) !== BigInt(v)) y = P - y;
  const z = BigInt('0x' + hashMessage(msg).toString('hex')), ri = inv(r, N);
  const q = add(mul([r, y], s * ri), mul(G, -z * ri));
  return q ? toAddress(q) : null;
}

/* signed tokens */
const secret = () => process.env.SESSION_SECRET || (process.env.GEMINI_API_KEY ? createHash('sha256').update('sonarline-session:' + process.env.GEMINI_API_KEY).digest('hex') : '');
const mac = b => createHmac('sha256', secret()).update(b).digest('base64url');
function seal(o) { if (!secret()) return ''; const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + mac(b); }
function open(t) {
  if (!secret() || typeof t !== 'string' || t.length > 1000) return null;
  const [b, m] = t.split('.'); if (!b || !m) return null;
  const x = Buffer.from(mac(b)), y = Buffer.from(m);
  if (x.length !== y.length || !timingSafeEqual(x, y)) return null;
  try { const o = JSON.parse(Buffer.from(b, 'base64url').toString()); return o && o.exp > Date.now() ? o : null; } catch { return null; }
}
module.exports = { keccak256, recover, seal, open, _test: { mul, G, N, inv, mod, b32, toAddress, hashMessage } };
