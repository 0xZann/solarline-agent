// Sonarline: Telegram bot webhook. Off until TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and Redis are set.
// Commands: /watch 0x… , /unwatch 0x… , /list , /new (busy new launches on or off) , /stop
const store = require('./_store');
const { tokenInfo, tg } = require('./_alerts');
const cron = require('./_cron');
const MAX = 15;
const HELP = 'I watch Robinhood Chain tokens for you.\n\n/watch 0x… follow a token\n/unwatch 0x… stop following it\n/list your tokens\n/new busy new launches, on or off\n/stop remove everything\n\nAlerts: price moves of 10% or more, and single buys of $500 or more. Not financial advice.';

async function drop(chat, a) {
  await store.pipe([['SREM', 'tg:u:' + chat, a], ['SREM', 'tg:w:' + a, chat]]);
  if (!Number(await store.cmd('SCARD', 'tg:w:' + a))) await store.pipe([['SREM', 'tg:tokens', a], ['DEL', 'tg:p:' + a]]);
}
module.exports = async (req, res) => {
  if (req.method === 'GET') return cron(req, res); // scheduler: send alerts
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!process.env.TELEGRAM_BOT_TOKEN || !secret || !store.ready) return res.status(503).json({ error: 'not_configured' });
  if (req.method !== 'POST' || req.headers['x-telegram-bot-api-secret-token'] !== secret) return res.status(401).json({ error: 'unauthorized' });
  const m = req.body && req.body.message, chat = m && m.chat && String(m.chat.id), text = String(m && m.text || '').trim();
  if (!chat || !text) return res.status(200).json({ ok: true });
  const [c0, arg = ''] = text.split(/\s+/), c = c0.toLowerCase().split('@')[0], a = (arg.match(/^0x[0-9a-fA-F]{40}$/) || [''])[0].toLowerCase();
  const say = t => tg('sendMessage', { chat_id: chat, text: t, disable_web_page_preview: true });
  try {
    if (c === '/watch' || (c === '/start' && a)) {
      if (!a) await say('Send the token contract, like: /watch 0x020bfc650a365f8bb26819deaabf3e21291018b4');
      else if (Number(await store.cmd('SCARD', 'tg:u:' + chat)) >= MAX) await say(`You can follow up to ${MAX} tokens. Remove one with /unwatch first.`);
      else {
        const t = await tokenInfo(a).catch(() => null);
        if (!t || !t.symbol) await say('I could not find a pool for that token on Robinhood Chain.');
        else { await store.pipe([['SADD', 'tg:u:' + chat, a], ['SADD', 'tg:w:' + a, chat], ['SADD', 'tg:tokens', a]]); await say(`Watching $${t.symbol}. I will message you on moves of 10% or more and buys of $500 or more.`); }
      }
    } else if (c === '/unwatch' && a) { await drop(chat, a); await say('Removed.'); }
    else if (c === '/list') { const l = await store.cmd('SMEMBERS', 'tg:u:' + chat); await say(l && l.length ? l.join('\n') : 'You are not following any token yet.'); }
    else if (c === '/new') { const on = Number(await store.cmd('SADD', 'tg:new', chat)); if (!on) await store.cmd('SREM', 'tg:new', chat); await say(on ? 'On: I will tell you when a new launch gets busy.' : 'Off: no more new launch alerts.'); }
    else if (c === '/stop') { for (const x of await store.cmd('SMEMBERS', 'tg:u:' + chat) || []) await drop(chat, x); await store.cmd('SREM', 'tg:new', chat); await say('Everything removed.'); }
    else await say(HELP);
  } catch { await say('Something went wrong. Please try again in a minute.').catch(() => {}); }
  return res.status(200).json({ ok: true });
};
