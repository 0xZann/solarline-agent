// Sonarline Agent: Gemini proxy for Vercel.
// Set GEMINI_API_KEY in Vercel > Settings > Environment Variables.
// Optional: GEMINI_MODEL (default tries gemini-3.5-flash-lite, then gemini-3.1-flash-lite, then gemini-3.6-flash)
// Optional: DAILY_LIMIT (default 15 questions per visitor per day)
// $SNRL holders get HOLDER_DAILY_LIMIT (default 50), checked on-chain in api/_holder.js after a signed wallet check (api/holder.js)

const DAILY = parseInt(process.env.DAILY_LIMIT || '15', 10);
const holder = require('./_holder');
const take = require('./_quota');
const { open } = require('./_crypto');
const MODELS = process.env.GEMINI_MODEL
  ? [process.env.GEMINI_MODEL]
  : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash'];
const TOOL_NAMES = new Set(['check_token_safety', 'check_wallet', 'search_tokens', 'get_market_list', 'get_token_activity', 'get_trending_tokens', 'get_supported_chains', 'get_launch_pairs', 'prepare_swap', 'prepare_bridge', 'prepare_send']);
const GUARD = 'You are Sonarline, an AI agent for on-chain crypto research on Robinhood Chain. Only help with crypto, blockchain and on-chain research topics; politely decline anything else. Never invent live prices, balances or transactions; only quote market figures returned by your tools. Never give buy or sell advice. You can prepare swaps, bridges and sends for the user to review, but you never move funds yourself. Only discuss Robinhood Chain. If asked about research on another chain, politely say Sonarline focuses on Robinhood Chain; bridging between Robinhood Chain and Ethereum or Base is the only exception. Sonarline is independent and not affiliated with Robinhood Markets; never answer as if you were Robinhood support.';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'not_configured' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || !Array.isArray(body.contents)) return res.status(400).json({ error: 'bad_request' });

  const { contents } = body;
  const size = JSON.stringify(contents).length;
  if (contents.length > 40 || size > 40000) return res.status(413).json({ error: 'too_long' });

  const tools = (Array.isArray(body.tools) ? body.tools : [])
    .filter(t => t && TOOL_NAMES.has(t.name))
    .map(t => {
      const d = { name: t.name, description: String(t.description || '').slice(0, 400) };
      if (t.parameters && t.parameters.properties && Object.keys(t.parameters.properties).length) d.parameters = t.parameters;
      return d;
    });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'x').split(',')[0].trim();
  // a turn is new unless the last message only returns tool results; the browser does not get a say
  const lastMsg = contents[contents.length - 1], lp = (lastMsg && Array.isArray(lastMsg.parts) && lastMsg.parts) || [];
  const isNew = !(lp.length && lp.every(p => p && p.functionResponse));
  // holder pass: issued by /api/holder only after the wallet signs. The balance is read again here.
  let limit = DAILY, who = 'ip|' + ip;
  const pass = open(body.pass);
  if (pass && pass.t === 'holder') { try { const h = await holder.check(pass.a); if (h.ok && h.limit > DAILY) { limit = h.limit; who = 'w|' + pass.a; } } catch { /* normal limit */ } }
  const quota = await take(req, res, who, limit, isNew);
  if (!quota.ok) return res.status(429).json({ error: 'daily_limit', limit });

  const payload = {
    systemInstruction: { parts: [{ text: GUARD }] },
    contents,
    generationConfig: { temperature: 0.6, maxOutputTokens: 900 },
  };
  if (tools.length) payload.tools = [{ functionDeclarations: tools }];

  let last = { status: 500, error: 'upstream_error' };
  const started = Date.now();
  for (const model of MODELS) {
    const left = 45000 - (Date.now() - started);
    if (left < 4000) break; // no time for another model
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), Math.min(15000, left));
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(payload),
        signal: ctl.signal,
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        const content = j.candidates && j.candidates[0] && j.candidates[0].content;
        if (!content || !content.parts) return res.status(200).json({ content: { role: 'model', parts: [{ text: 'I could not answer that. Try rephrasing your question.' }] } });
        return res.status(200).json({ content, model });
      }
      last = { status: r.status === 429 ? 429 : 502, error: r.status === 429 ? 'rate_limited' : 'upstream_error', detail: j.error && j.error.message };
      if (![404, 429, 500, 503].includes(r.status)) break; // only fall back to the next model on these
    } catch (e) {
      last = e && e.name === 'AbortError' ? { status: 504, error: 'timeout' } : { status: 502, error: 'upstream_error' };
    } finally { clearTimeout(timer); }
  }
  await quota.refund();
  return res.status(last.status).json(last);
};
