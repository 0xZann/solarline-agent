// Sonarline: red-flag check for one Robinhood Chain token.
// GET /api/safety?address=0x<token>
// Data: GoPlus (contract scan, taxes, holders, LP) and DexScreener (pools, volume, age).
// It reports signals, never a "safe" verdict.
const { EXPLORER, SNRL, num, getJSON, pools, curve, liq } = require('./_dex');
const usd = n => n == null ? '—' : '$' + (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : n.toFixed(n < 10 ? 2 : 0));
const yes = v => String(v) === '1', known = v => v === '0' || v === '1' || v === 0 || v === 1;
const POOL_MANAGER = '0x8366a39cc670b4001a1121b8f6a443a643e40951'; // Uniswap v4: holds every v4 pool's tokens
const BURN = /^0x0{40}$|^0x0{36}dead$/;

module.exports = async (req, res) => {
  const address = String(req.query?.address || '').trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return res.status(400).json({ error: 'bad_address' });
  const [g0, ps0] = await Promise.all([
    getJSON('https://api.gopluslabs.io/api/v1/token_security/4663?contract_addresses=' + address).then(j => (j.result && (j.result[address] || Object.values(j.result)[0])) || {}).catch(() => null),
    pools(address).catch(() => null),
  ]);
  if (!g0 && !ps0) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'upstream_unavailable' }); }
  const g = g0 || {}, ps = ps0 || [], cv = ps.length ? null : await curve(address).catch(() => null);
  const p = ps[0] || (cv && { pairAddress: cv.pair, baseToken: cv.base, marketCap: cv.marketCap, txns: cv.txns, volume: cv.volume }) || null;
  const name = (p && p.baseToken.name) || g.token_name || '', symbol = (p && p.baseToken.symbol) || g.token_symbol || '';
  if (!symbol) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'not_found' }); }

  const checks = [], missing = [];
  const add = (key, label, value, level, note) => checks.push({ key, label, value, level, note });
  const official = !!SNRL && address === SNRL;
  if (!official && (/sonarline/i.test(name) || /^\$?snrl$/i.test(symbol)))
    add('copy', 'Name copy', 'Uses the Sonarline name', 'risk', SNRL ? 'This is not the official $SNRL. The only official contract is ' + SNRL + '.' : 'The official $SNRL is not live on Robinhood Chain yet. Treat this as a copy.');

  // liquidity
  if (cv) {
    add('liquidity', 'Pool liquidity', `Pons curve ${cv.curve.progressPct.toFixed(1)}%`, 'warn', `No DEX pool yet: buyers have put in ${cv.curve.raisedEth.toFixed(2)} of the ${cv.curve.targetEth} ETH needed. Expect big price moves on larger trades.`);
    add('curvefee', 'Curve trading fee', '3% per trade', 'info', 'Pons takes 1% and the creator fee is 2%, on every buy and sell.');
  } else if (p) {
    const l = liq(p), mc = num(p.marketCap) || num(p.fdv), ratio = mc ? l / mc * 100 : null;
    add('liquidity', 'Pool liquidity', usd(l) + (ratio != null ? ` (${ratio < 1 ? ratio.toFixed(1) : ratio.toFixed(0)}% of market cap)` : ''), l < 1000 ? 'risk' : l < 10000 ? 'warn' : 'ok',
      l < 1000 ? 'Very thin: a small sell can move the price a lot.' : l < 10000 ? 'Thin: expect big price moves on larger trades.' : 'Enough depth for small and mid-size trades.' + (ps.length > 1 ? ` This is the deepest of ${ps.length} pools.` : ''));
  } else add('liquidity', 'Pool liquidity', 'No pool found', 'warn', 'DexScreener lists no pool for this token yet.');

  // contract scan
  if (known(g.is_open_source)) {
    if (yes(g.is_honeypot) || yes(g.cannot_sell_all)) add('honeypot', 'Can you sell it?', yes(g.is_honeypot) ? 'Honeypot' : 'Selling is limited', 'risk', 'GoPlus found that holders may not be able to sell all their tokens.');
    else if (known(g.is_honeypot)) add('honeypot', 'Can you sell it?', 'No honeypot found', 'ok', 'The GoPlus scan did not find a block on selling.');
    else missing.push('whether you can sell it');
    add('source', 'Contract source', yes(g.is_open_source) ? 'Published' : 'Hidden', yes(g.is_open_source) ? 'ok' : 'risk', yes(g.is_open_source) ? 'Anyone can read the contract code.' : 'The code is not published, so nobody can check what it does.');
    const bt = num(g.buy_tax), st = num(g.sell_tax);
    if (bt != null && st != null) { const m = Math.max(bt, st) * 100; add('tax', 'Buy / sell tax', `${+(bt * 100).toFixed(1)}% / ${+(st * 100).toFixed(1)}%`, m > 10 ? 'risk' : m > 3 ? 'warn' : 'ok', m > 3 ? 'A tax is taken from trades on top of the pool fee.' : 'Little or no token tax. The pool fee still applies.'); }
    else missing.push('buy and sell tax');
    const owner = String(g.owner_address || '').toLowerCase(), renounced = !owner || BURN.test(owner);
    const powers = [[g.is_mintable, 'mint new tokens'], [g.transfer_pausable, 'pause transfers'], [g.is_blacklisted, 'block wallets'], [g.slippage_modifiable, 'change the tax'], [g.owner_change_balance, 'change balances']].filter(x => yes(x[0])).map(x => x[1]);
    if (yes(g.hidden_owner) || yes(g.can_take_back_ownership)) add('owner', 'Contract owner', yes(g.hidden_owner) ? 'Hidden owner' : 'Can be taken back', 'risk', 'Someone may keep control even if ownership looks renounced.');
    else add('owner', 'Contract owner', renounced ? 'None' : 'Active', renounced || !powers.length ? 'ok' : 'warn', renounced ? 'No owner address was found.' : 'An owner address can still call owner functions.');
    if (powers.length) add('powers', 'Contract powers', powers.length + ' found', !renounced && (yes(g.is_mintable) || yes(g.owner_change_balance)) ? 'risk' : 'warn', 'The code can ' + powers.join(', ') + '.');
    if (yes(g.is_proxy)) add('proxy', 'Upgradeable', 'Yes', 'warn', 'The contract logic can be replaced later.');
  } else missing.push('contract code and taxes (no GoPlus scan yet)');

  // locked liquidity, when GoPlus knows the LP holders
  const lps = Array.isArray(g.lp_holders) ? g.lp_holders : [];
  if (lps.length) {
    const lock = lps.reduce((s, h) => s + (yes(h.is_locked) || BURN.test(String(h.address).toLowerCase()) ? num(h.percent) || 0 : 0), 0) * 100;
    add('lplock', 'Locked liquidity', lock.toFixed(0) + '% seen locked', lock >= 80 ? 'ok' : 'warn', lock >= 80 ? 'Most of the scanned liquidity is locked or burned.' : 'GoPlus does not see a lock on most of it. Some launchpads lock liquidity in ways it does not detect, so check the launch page.');
  } else missing.push('whether liquidity is locked');

  // creator
  const creator = /^0x[0-9a-fA-F]{40}$/.test(g.creator_address || '') ? g.creator_address.toLowerCase() : null, cp = num(g.creator_percent);
  if (creator && cp != null) { const c = cp * 100; add('creator', 'Creator wallet holds', c.toFixed(2) + '% of supply', c > 10 ? 'risk' : c > 5 ? 'warn' : 'ok', c > 10 ? 'A large share in one wallet: a sale could crash the price.' : c > 5 ? 'Notable share in the creator wallet.' : 'The creator wallet holds a small share.'); }

  // holder spread: pools, burned and locked tokens are left out
  const poolSet = new Set([POOL_MANAGER, ...ps.map(x => String(x.pairAddress).toLowerCase()), cv ? cv.pair : '', ...(Array.isArray(g.dex) ? g.dex : []).map(x => String(x.pair || '').toLowerCase())]);
  let raw = (Array.isArray(g.holders) ? g.holders : []).map(h => ({ address: h.address, percent: num(h.percent), locked: yes(h.is_locked), pool: /pool/i.test(h.tag || '') }));
  raw = raw.filter(h => /^0x[0-9a-fA-F]{40}$/.test(h.address || '') && h.percent > 0 && h.percent <= 1).map(h => ({ ...h, address: h.address.toLowerCase() }));
  const isPool = h => h.pool || poolSet.has(h.address);
  const wallets = raw.filter(h => !isPool(h) && !h.locked && !BURN.test(h.address) && h.address !== address).slice(0, 10).map(h => ({ address: h.address, pct: h.percent * 100, creator: h.address === creator }));
  const top = wallets.reduce((s, w) => s + w.pct, 0), inPool = raw.filter(isPool).reduce((s, h) => s + h.percent * 100, 0);
  if (wallets.length) {
    const one = wallets[0].pct;
    add('top10', `Top ${wallets.length} wallets hold`, top.toFixed(2) + '% of supply', top > 40 || one > 15 ? 'risk' : top > 20 || one > 7 ? 'warn' : 'ok',
      (top > 40 || one > 15 ? 'Supply is concentrated: a few wallets can move the price hard.' : top > 20 || one > 7 ? 'Some concentration in the largest wallets.' : 'No heavy concentration outside the pools.') + ' Exchange wallets can be among them.');
  } else missing.push('holder spread');

  // holders, age, activity
  const holders = num(g.holder_count);
  if (holders) add('holders', 'Holders', holders.toLocaleString('en-US'), holders < 25 ? 'warn' : 'ok', holders < 25 ? 'Very few holders so far.' : 'Holder count from GoPlus.');
  const src = cv ? 'On the Pons curve, from GeckoTerminal.' : 'In the deepest pool, from DexScreener.';
  const born = cv ? cv.createdAt : Math.min(...ps.map(x => num(x.pairCreatedAt)).filter(Boolean));
  if (Number.isFinite(born)) { const h = (Date.now() - born) / 3600000; add('age', cv ? 'Launched' : 'First pool', h < 1.5 ? '1 hour ago' : h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`, h < 24 ? 'warn' : 'info', h < 24 ? 'Brand-new tokens carry more risk.' : 'Age of the oldest pool on DexScreener.'); }
  const tx = p && p.txns && p.txns.h24;
  if (tx) add('flow', 'Trades 24h', `${tx.buys} buys / ${tx.sells} sells`, tx.buys > 20 && !tx.sells ? 'risk' : 'info', tx.buys > 20 && !tx.sells ? 'Many buys and no sells: selling may be blocked.' : src);
  const v24 = p && num(p.volume && p.volume.h24);
  if (v24 != null) add('volume', 'Volume 24h', usd(v24), v24 < 100 ? 'warn' : 'info', v24 < 100 ? 'Very little trading in the last 24 hours.' : src);

  const counts = checks.reduce((a, c) => (a[c.level] = (a[c.level] || 0) + 1, a), {});
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
  return res.status(200).json({
    token: { address, name, symbol, official, creator, pool: p ? p.pairAddress : null, image: p?.info?.imageUrl || null },
    summary: { risk: counts.risk || 0, warn: counts.warn || 0, ok: counts.ok || 0 },
    checks,
    spread: { top10: wallets.length ? top : null, pool: inPool || null, wallets, source: 'GoPlus' },
    not_checked: [...missing, 'whether top wallets are linked'],
    explorer: `${EXPLORER}/token/${address}?tab=holders`,
    source: 'GoPlus, DexScreener',
    updated: new Date().toISOString(),
  });
};
