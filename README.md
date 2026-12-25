# Sonarline Agent

Static site + Vercel functions. Chain: Robinhood Chain mainnet (chain ID 4663). Set these in Vercel > Settings > Environment Variables:

| Name | What | Needed for |
| --- | --- | --- |
| GEMINI_API_KEY | Google AI Studio API key | Agent chat |
| REOWN_PROJECT_ID | Reown (WalletConnect) project ID | Connect wallet |
| PINATA_JWT | Pinata API JWT | Token image upload (launchpad) |
| LAUNCH_ENABLED | set to `false` to switch launches off | optional |
| SNRL_CA | $SNRL contract on Robinhood Chain; turns on the token section, holder perk, Buy button and Official tag | after the token launch |
| ROBINHOOD_RPC_URL | custom Robinhood Chain RPC (chain ID 4663) | optional |
| DAILY_LIMIT | agent questions per visitor per day (default 15) | optional |
| HOLDER_MIN_USD | $SNRL value a wallet needs for the holder perk (default 20) | optional |
| HOLDER_DAILY_LIMIT | agent questions per day for holders (default 50) | optional |
| KV_REST_API_URL, KV_REST_API_TOKEN | Upstash Redis (Vercel > Storage adds both by itself) | exact daily limits, Telegram alerts |
| SESSION_SECRET | any long random text; signs holder passes | optional, derived from GEMINI_API_KEY if empty |
| TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_NAME | from @BotFather, name without @ | Telegram alerts |
| TELEGRAM_WEBHOOK_SECRET, CRON_SECRET | two different long random texts (letters and digits) | Telegram alerts |

Without Redis the daily limit still works, using memory plus a signed cookie, but clearing cookies after a cold start can reset it.

Telegram alerts stay off until every variable above is set. Then:
1. Register the webhook once: `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://sonarline.fun/api/telegram&secret_token=<TELEGRAM_WEBHOOK_SECRET>`
2. Have a scheduler (for example cron-job.org) call `https://sonarline.fun/api/telegram` (GET) every 5 minutes with the header `Authorization: Bearer <CRON_SECRET>`.

The launchpad turns on by itself when REOWN_PROJECT_ID and PINATA_JWT are set.

Files: `api/chat.js` (agent), `api/trending.js`, `api/token.js`, `api/trades.js` (market data, no key),
`api/config.js` (public settings), `api/holder.js` + `api/_holder.js` ($SNRL holder check), `api/upload.js` (Pinata), `launch/` (wallet + Clanker v5 bundle).

Also: `api/_quota.js` + `api/_store.js` (limits), `api/telegram.js` + `api/_cron.js` (alerts), `api/preview.js` + `api/_og.js` (token link previews), `api/logo.js` (token logos on our own domain), `api/_dex.js` (chain settings, DexScreener). Contract checks and holder lists come from GoPlus. Wallet pages read Blockscout from the visitor's browser, because it refuses requests from hosted servers.

Keep `api/` at 12 files or fewer without a leading `_`: that is the limit per deployment on Vercel's free plan.
