// Sonarline: red-flag check for one Elysium token.
// GET /api/safety?address=0x<token>
// Data: Montra token API (launch, fees, liquidity seal, holders, trades), DexScreener (pool liquidity),
// and one balanceOf call on the Elysium RPC for the creator's share of supply.
// It reports signals, never a "safe" verdict.

const RPC = process.env.ELYSIUM_RPC_URL || 'https://rpc.elysium.kinetiq.xyz';
const SNRL = '0x9c07cc15cca72911503459f639dd04c9d0e23ac3';
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

async function getJSON(url, opt = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { ...opt, headers: { accept: 'application/json', ...(opt.headers || {}) }, signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function balanceOf(token, who) {
  const j = await getJSON(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: token, data: '0x70a08231' + who.slice(2).toLowerCase().padStart(64, '0') }, 'latest'] }),
  });
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return BigInt(j.result && j.result !== '0x' ? j.result : '0x0');
}

const pct = (part, whole) => whole > 0n ? Number((part * 1000000n) / whole) / 10000 : null; // 4 decimals
const usd = n => n == null ? '—' : '$' + (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : n.toFixed(n < 10 ? 2 : 0));

module.exports = async (req, res) => {
  const address = String(req.query?.address || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return res.status(400).json({ error: 'bad_address' });

  let m;
  try { m = await getJSON('https://api.montramarkets.xyz/api/tokens/' + address); }
  catch (e) { res.setHeader('Cache-Control', 'no-store'); return res.status(e.message === 'status 404' ? 404 : 502).json({ error: e.message === 'status 404' ? 'not_found' : 'upstream_unavailable' }); }

  const pool = /^0x[0-9a-fA-F]{64}$/.test(m.poolId || '') ? m.poolId : null;
  const supply = (() => { try { return BigInt(String(m.supply || '0')); } catch { return 0n; } })();
  const creator = /^0x[0-9a-fA-F]{40}$/.test(m.creator || '') ? m.creator.toLowerCase() : null;

  const [dex, creatorBal, top] = await Promise.all([
    pool ? getJSON(`https://api.dexscreener.com/latest/dex/pairs/elysium/${pool}`).then(j => (j.pairs && j.pairs[0]) || j.pair || null).catch(() => null) : null,
    creator ? balanceOf(address, creator).catch(() => null) : null,
    getJSON(`https://api.montramarkets.xyz/api/tokens/${address}/holders?limit=10`).catch(() => null),
  ]);

  const checks = [];
  const add = (key, label, value, level, note) => checks.push({ key, label, value, level, note });
  const official = address === SNRL;

  // copies of Sonarline
  if (!official && (/sonarline/i.test(m.name || '') || /^snrl$/i.test(m.symbol || '')))
    add('copy', 'Name copy', 'Uses the Sonarline name', 'risk', 'This is not the official $SNRL. The only official contract is ' + SNRL + '.');

  // liquidity
  const liq = dex ? num(dex.liquidity && dex.liquidity.usd) : null;
  const mc = num(m.marketCapUsd);
  if (liq != null) {
    const ratio = mc ? liq / mc * 100 : null;
    add('liquidity', 'Pool liquidity', usd(liq) + (ratio != null ? ` (${ratio.toFixed(0)}% of market cap)` : ''),
      liq < 1000 ? 'risk' : liq < 10000 ? 'warn' : 'ok',
      liq < 1000 ? 'Very thin: a small sell can move the price a lot.' : liq < 10000 ? 'Thin: expect big price moves on larger trades.' : 'Enough depth for small and mid-size trades.');
  } else add('liquidity', 'Pool liquidity', 'Unknown', 'info', 'DexScreener has no liquidity figure for this pool yet.');

  // Montra launches: the hook puts the whole supply in one pool position with no function to take it out,
  // and the token has no owner, mint, pause or blacklist (montramarkets.xyz/docs/launching).
  const montraLaunch = !!(m.launchTx || m.launchBlock);
  if (montraLaunch) {
    add('lplock', 'Launch liquidity', 'Locked for good', 'ok', 'Launched on Montra: the pool position has no function to withdraw it, so the creator cannot pull it.');
    add('contract', 'Token contract', 'No owner, no mint', 'ok', 'Montra standard token: no owner, no minting, no pause or blacklist.');
  }
  if (typeof m.liquiditySealed === 'boolean')
    add('sealed', 'Outside liquidity', m.liquiditySealed ? 'Not accepted' : 'Accepted', 'info',
      m.liquiditySealed ? 'The pool refuses liquidity from other providers.' : 'Other providers can add liquidity to this pool too.');

  // creator
  if (creator && creatorBal != null && supply > 0n) {
    const p = pct(creatorBal, supply);
    add('creator', 'Creator wallet holds', p.toFixed(2) + '% of supply', p > 10 ? 'risk' : p > 5 ? 'warn' : 'ok',
      p > 10 ? 'A large share in one wallet: a sale could crash the price.' : p > 5 ? 'Notable share in the creator wallet.' : 'The creator wallet holds a small share.');
  }
  const st = m.stats || {};
  if (st.creatorFees != null && st.creatorClaimed != null)
    add('creatorfees', 'Creator fees claimed', `${(Number(BigInt(String(st.creatorClaimed || '0')) / 10n ** 14n) / 1e4).toFixed(4)} of ${(Number(BigInt(String(st.creatorFees || '0')) / 10n ** 14n) / 1e4).toFixed(4)} ${m.quote?.symbol || 'quote'}`, 'info', 'Trading fees the creator has earned and withdrawn so far.');

  // fees
  const fee = num(m.totalFeePips);
  if (fee != null) {
    const f = fee / 10000;
    const fixed = m.pool && m.pool.feeFixed === true;
    add('fee', 'Trading fee', f.toFixed(2) + '% per trade' + (fixed ? ', fixed' : ''), f > 5 ? 'risk' : f > 3 ? 'warn' : 'ok',
      (f > 5 ? 'High fee on every buy and sell. ' : '') + (montraLaunch ? (fixed ? 'The fee is fixed for good.' : 'On Montra a fee can only be lowered, never raised.') : 'Same fee on buys and sells.'));
  }

  // holder spread: Montra leaves the pool, the hook and the token itself out of this list
  const t10 = top ? num(top.top10Pct) : null;
  const spread = (top && Array.isArray(top.holders) ? top.holders : []).filter(h => /^0x[0-9a-fA-F]{40}$/.test(h.address || '') && num(h.pct) > 0)
    .slice(0, 10).map(h => ({ address: h.address.toLowerCase(), pct: num(h.pct), creator: h.isCreator === true }));
  if (t10 != null) {
    const one = spread[0] ? spread[0].pct : 0;
    add('top10', 'Top 10 wallets hold', t10.toFixed(2) + '% of supply', t10 > 40 || one > 15 ? 'risk' : t10 > 20 || one > 7 ? 'warn' : 'ok',
      t10 > 40 || one > 15 ? 'Supply is concentrated: a few wallets can move the price hard.' : t10 > 20 || one > 7 ? 'Some concentration in the largest wallets.' : 'No heavy concentration outside the pool.');
  }

  // holders, age, activity
  const holders = num(m.holders);
  if (holders != null) add('holders', 'Holders', holders.toLocaleString('en-US'), holders < 25 ? 'warn' : 'ok', holders < 25 ? 'Very few holders so far.' : 'Holder count from Montra.');
  if (m.launchedAt) {
    const h = (Date.now() - Number(m.launchedAt)) / 3600000;
    add('age', 'Launched', h < 48 ? `${Math.max(1, Math.round(h))} hours ago` : `${Math.round(h / 24)} days ago`, h < 24 ? 'warn' : 'info', h < 24 ? 'Brand-new tokens carry more risk.' : 'Time since launch on Montra.');
  }
  if (st.buys != null && st.sells != null)
    add('flow', 'All-time trades', `${st.buys} buys / ${st.sells} sells`, 'info', 'Every swap since launch, from Montra.');
  const v24 = num(m.volume24hUsd);
  if (v24 != null) add('volume', 'Volume 24h', usd(v24), v24 < 100 ? 'warn' : 'info', v24 < 100 ? 'Very little trading in the last 24 hours.' : '24-hour volume from Montra.');
  if (m.graduation && m.graduation.stage) add('stage', 'Montra stage', String(m.graduation.stage), 'info', 'Launch stage on Montra.');

  const counts = checks.reduce((a, c) => (a[c.level] = (a[c.level] || 0) + 1, a), {});
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
  return res.status(200).json({
    token: { address, name: m.name, symbol: m.symbol, official, creator, pool, image: m.imageUrl || null },
    summary: { risk: counts.risk || 0, warn: counts.warn || 0, ok: counts.ok || 0 },
    checks,
    spread: { top10: t10, pool: top ? num(top.inPoolPct) : null, wallets: spread },
    not_checked: ['contract source code', 'whether top wallets are linked', 'other pools for this token'],
    explorer: `https://elysium.kinetiq.xyz/token/${address}`,
    source: 'Montra, DexScreener, Elysium RPC',
    updated: new Date().toISOString(),
  });
};
