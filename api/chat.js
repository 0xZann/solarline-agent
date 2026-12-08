// Sonarline Agent: Gemini proxy for Vercel.
// Set GEMINI_API_KEY in Vercel > Settings > Environment Variables.
// Optional: GEMINI_MODEL (default tries gemini-3.5-flash-lite, then gemini-3.1-flash-lite, then gemini-3.6-flash)
// Optional: DAILY_LIMIT (default 15 questions per visitor per day)
// $SNRL holders get HOLDER_DAILY_LIMIT (default 50), checked on-chain in api/_holder.js

const DAILY = parseInt(process.env.DAILY_LIMIT || '15', 10);
const holder = require('./_holder');
const MODELS = process.env.GEMINI_MODEL
  ? [process.env.GEMINI_MODEL]
  : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash'];
const TOOL_NAMES = new Set(['check_token_safety', 'search_tokens', 'get_market_list', 'get_token_activity', 'get_trending_tokens', 'get_supported_chains', 'get_launch_pairs', 'prepare_swap', 'prepare_bridge', 'prepare_send']);
const GUARD = 'You are Sonarline, an AI agent for on-chain crypto research on Elysium. Only help with crypto, blockchain and on-chain research topics; politely decline anything else. Never invent live prices, balances or transactions; only quote market figures returned by your tools. Never give buy or sell advice. You can prepare swaps, bridges and sends for the user to review, but you never move funds yourself. Only discuss Elysium. If asked about research on another chain, politely say Sonarline focuses on Elysium; bridging into or out of Elysium from Ethereum, Base or Robinhood Chain is the only exception.';

// best-effort per-IP counter (resets when the function cold-starts)
const hits = new Map();
const day = () => new Date().toISOString().slice(0, 10);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'not_configured' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || !Array.isArray(body.contents)) return res.status(400).json({ error: 'bad_request' });

  const { contents, newTurn } = body;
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
  const k = ip + '|' + day();
  const rec = hits.get(k) || { q: 0, calls: 0 };
  let limit = DAILY;
  if (body.holder) { try { const h = await holder.check(body.holder); if (h.ok) limit = Math.max(DAILY, h.limit); } catch { /* fall back to the normal limit */ } }
  if (newTurn && rec.q >= limit) return res.status(429).json({ error: 'daily_limit', limit });
  if (rec.calls >= limit * 5) return res.status(429).json({ error: 'daily_limit', limit });
  if (newTurn) rec.q++;
  rec.calls++;
  hits.set(k, rec);
  if (hits.size > 5000) hits.clear();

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
  if (newTurn) rec.q = Math.max(0, rec.q - 1);
  return res.status(last.status).json(last);
};
