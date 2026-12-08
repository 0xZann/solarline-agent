# Sonarline Agent

Static site + Vercel functions. Set these in Vercel > Settings > Environment Variables:

| Name | What | Needed for |
| --- | --- | --- |
| GEMINI_API_KEY | Google AI Studio API key | Agent chat |
| REOWN_PROJECT_ID | Reown (WalletConnect) project ID | Connect wallet |
| PINATA_JWT | Pinata API JWT | Token image upload (launchpad) |
| LAUNCH_ENABLED | set to `false` to switch launches off | optional |
| ELYSIUM_RPC_URL | custom Elysium RPC | optional |
| DAILY_LIMIT | agent questions per visitor per day (default 15) | optional |
| HOLDER_MIN_USD | $SNRL value a wallet needs for the holder perk (default 20) | optional |
| HOLDER_DAILY_LIMIT | agent questions per day for holders (default 50) | optional |

The launchpad turns on by itself when REOWN_PROJECT_ID and PINATA_JWT are set.

Files: `api/chat.js` (agent), `api/trending.js`, `api/token.js`, `api/trades.js` (market data, no key),
`api/config.js` (public settings), `api/holder.js` + `api/_holder.js` ($SNRL holder check), `api/upload.js` (Pinata), `launch/` (wallet + Clanker v5 bundle).
