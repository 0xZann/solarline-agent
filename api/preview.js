// Sonarline: link preview for /token/robinhood/<pool>. vercel.json sends only link-preview bots here
// (X, Telegram, Discord...). People always get the normal app.
const run = require('./_run');
const token = require('./token');
const image = require('./_og');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = async (req, res) => {
  if (req.query?.image) return image(req, res);
  const pair = (String(req.query?.pair || '').match(/^0x(?:[0-9a-fA-F]{64}|[0-9a-fA-F]{40})$/) || [''])[0];
  const t = pair ? await run(token, { chain: 'robinhood', pair }) : null;
  const sym = t && t.base && t.base.symbol ? '$' + String(t.base.symbol).replace(/^\$/, '').slice(0, 24) : '';
  const title = sym ? `${sym} on Robinhood Chain | Sonarline` : 'Sonarline | AI Agent for On-chain Research';
  const desc = sym ? `Live price, trades, holder spread and a red-flag check for ${sym}.` : 'Sonarline is an AI agent for on-chain research on Robinhood Chain.';
  const img = t ? `https://sonarline.fun/api/preview?image=1&amp;pair=${pair}` : 'https://sonarline.fun/thumb-hood.png';
  const url = 'https://sonarline.fun/' + (pair ? 'token/robinhood/' + pair : '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', t ? 'public, s-maxage=300, stale-while-revalidate=600' : 'no-store');
  return res.status(200).send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Sonarline"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${img}"></head><body><a href="${url}">${esc(title)}</a></body></html>`);
};
