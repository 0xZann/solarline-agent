// Sonarline: sends Telegram alerts. Served by GET /api/telegram. Call it every few minutes from a scheduler with
// "Authorization: Bearer <CRON_SECRET>". Off until the bot, Redis and CRON_SECRET are set.
const store = require('./_store');
const { tokenInfo, tradesOf, newTokens, tg, diff, isBusy, link, money } = require('./_alerts');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret || !process.env.TELEGRAM_BOT_TOKEN || !store.ready) return res.status(503).json({ error: 'not_configured' });
  if (req.headers.authorization !== 'Bearer ' + secret) return res.status(401).json({ error: 'unauthorized' });
  if (!await store.cmd('SET', 'tg:lock', '1', 'NX', 'EX', 50)) return res.status(200).json({ skipped: 'already running' });
  const started = Date.now(); let checked = 0, sent = 0;
  const send = async (chats, text) => { for (const id of chats) { const r = await tg('sendMessage', { chat_id: id, text, disable_web_page_preview: true }).catch(() => null); if (r && r.ok) sent++; } };
  const tokens = (await store.cmd('SMEMBERS', 'tg:tokens') || []).sort();
  const from = tokens.length ? Number(await store.cmd('GET', 'tg:pos') || 0) % tokens.length : 0;
  for (let i = 0; i < tokens.length && Date.now() - started < 35000; i += 5) {
    await Promise.all(Array.from({ length: Math.min(5, tokens.length - i) }, (_, j) => tokens[(from + i + j) % tokens.length]).map(async a => {
      try {
        const [t, raw] = await Promise.all([tokenInfo(a), store.cmd('GET', 'tg:p:' + a)]);
        if (!t) return;
        const tr = await tradesOf(t.poolId);
        const { out, next } = diff(t, tr, raw ? JSON.parse(raw) : null);
        await store.cmd('SET', 'tg:p:' + a, JSON.stringify(next));
        if (out.length) await send(await store.cmd('SMEMBERS', 'tg:w:' + a) || [], out.join('\n') + '\n' + link(t));
      } catch { /* try again next run */ }
    }));
    checked = Math.min(tokens.length, i + 5);
  }
  if (tokens.length) await store.cmd('SET', 'tg:pos', String((from + checked) % tokens.length));
  try {
    const subs = await store.cmd('SMEMBERS', 'tg:new') || [];
    if (subs.length) for (const t of (await newTokens()).filter(t => isBusy(t)).slice(0, 3))
      if (await store.cmd('SET', 'tg:busy:' + t.address, '1', 'NX', 'EX', 172800)) await send(subs, `🔥 New launch getting busy: $${t.symbol}\n${money(t.vol)} volume, ${money(t.liq)} liquidity\n${link({ poolId: t.url.split('/').pop() })}`);
  } catch { /* next run */ }
  return res.status(200).json({ checked, of: tokens.length, sent });
};
