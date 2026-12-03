# Sonarline Agent

Static site: `index.html` + `logos/` + `tokens/` + `thumb.png`.

Run locally: `npx serve .` or `python3 -m http.server 8080`

Note: the agent chat uses Claude's artifact runtime (`claude.use('sample')`).
Outside claude.ai it shows as unavailable until a backend (e.g. an API route on Vercel) is connected.
