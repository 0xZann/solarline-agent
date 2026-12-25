// Sonarline: shared rules for Telegram alerts.
const API = 'https://api.montramarkets.xyz/api/tokens';
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const MOVE = 10;      // % move since the last alert
const BIG_BUY = 500;  // USD
const BUSY = { vol: 5000, holders: 25, hours: 24 };

async function getJSON(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try { const r = await fetch(url, { headers: { accept: 'application/json' }, signal: ctl.signal }); if (!r.ok) throw new Error('status ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false }));
}
const px = n => n >= 1 ? '$' + n.toFixed(2) : '$' + Number(n.toPrecision(3)).toFixed(Math.min(14, Math.max(2, 2 - Math.floor(Math.log10(n || 1)))));
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const link = t => /^0x[0-9a-fA-F]{64}$/.test(t.poolId || '') ? `https://sonarline.fun/token/elysium/${t.poolId}` : `https://montramarkets.xyz/token/${t.address}`;

// pure: what changed for one token since `prev`
function diff(token, trades, prev) {
  const price = num(token.priceUsd), out = [], sym = '$' + token.symbol;
  const last = trades.reduce((m, t) => Math.max(m, num(t.t)), prev ? prev.t : 0);
  if (!prev) return { out, next: { p: price, t: last } };
  let ref = prev.p;
  if (ref > 0 && price > 0) {
    const ch = (price / ref - 1) * 100;
    if (Math.abs(ch) >= MOVE) { out.push(`${ch > 0 ? '📈' : '📉'} ${sym} ${ch > 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(1)}% since your last alert, now ${px(price)}`); ref = price; }
  } else ref = price;
  const q = token.quote || {}, usd = t => num(t.quoteAmount) / 10 ** (q.decimals ?? 18) * num(q.usd);
  const big = trades.filter(t => t.isBuy && num(t.t) > prev.t && usd(t) >= BIG_BUY).sort((a, b) => usd(b) - usd(a));
  if (big.length) { const w = String(big[0].trader || big[0].sender || ''); out.push(`🟢 Big buy on ${sym}: ${money(usd(big[0]))} by ${w.slice(0, 6)}…${w.slice(-4)}${big.length > 1 ? ` and ${big.length - 1} more` : ''}`); }
  return { out, next: { p: ref, t: last } };
}
const isBusy = (t, now = Date.now()) => num(t.volume24hUsd) >= BUSY.vol && num(t.holders) >= BUSY.holders && now - num(t.launchedAt) < BUSY.hours * 3600000;
module.exports = { API, getJSON, tg, diff, isBusy, link, money };
