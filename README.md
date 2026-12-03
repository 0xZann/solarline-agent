# Sonarline Agent

Static site + Vercel functions.

- `index.html`: the site
- `api/chat.js`: agent chat (Gemini). Needs env var `GEMINI_API_KEY` in Vercel.
- `api/trending.js`: live trending tokens (GeckoTerminal / DexScreener, no key)
- `api/token.js`: live token page stats (DexScreener, no key)
