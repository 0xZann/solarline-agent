// Sonarline Agent: public launchpad settings, read from Vercel environment variables.
// REOWN_PROJECT_ID (public by design), PINATA_JWT (secret, only checked for presence here),
// LAUNCH_ENABLED ("false" turns the launchpad off), SNRL_CA (token contract).
const store = require('./_store');
const { SNRL } = require('./_dex');
module.exports = (req, res) => {
  const projectId = process.env.REOWN_PROJECT_ID || '';
  const hasUpload = !!process.env.PINATA_JWT;
  const off = String(process.env.LAUNCH_ENABLED || '').toLowerCase() === 'false';
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  res.status(200).json({
    walletEnabled: !!projectId,
    launchEnabled: !!projectId && hasUpload && !off,
    reownProjectId: projectId,
    // official $SNRL contract on Robinhood Chain; empty until SNRL_CA is set in Vercel
    snrlCa: SNRL,
    agentEnabled: !!process.env.GEMINI_API_KEY,
    // Telegram alerts: shown only when the bot, Redis and both secrets are set
    telegramBot: store.ready && process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_WEBHOOK_SECRET && process.env.CRON_SECRET && /^\w{5,32}$/.test(process.env.TELEGRAM_BOT_NAME || '') ? process.env.TELEGRAM_BOT_NAME : '',
    // LI.FI key for the swap widget. It runs in the browser, so it is visible to visitors by design.
    lifiApiKey: process.env.LIFI_API_KEY || '',
  });
};
