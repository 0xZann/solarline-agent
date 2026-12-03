# Sonarline Agent

Static site + Vercel functions. Set these in Vercel > Settings > Environment Variables:

| Name | What | Needed for |
| --- | --- | --- |
| GEMINI_API_KEY | Google AI Studio API key | Agent chat |
| REOWN_PROJECT_ID | Reown (WalletConnect) project ID | Connect wallet |
| PINATA_JWT | Pinata API JWT | Token image upload (launchpad) |
| LAUNCH_ENABLED | set to `false` to switch launches off | optional |
| ELYSIUM_RPC_URL | custom Elysium RPC | optional |

The launchpad turns on by itself when REOWN_PROJECT_ID and PINATA_JWT are set.

Files: `api/chat.js` (agent), `api/trending.js`, `api/token.js`, `api/trades.js` (market data, no key),
`api/config.js` (public settings), `api/upload.js` (Pinata), `launch/` (wallet + Clanker v5 bundle).
