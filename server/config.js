// Server settings. Read once at start-up from environment variables; no secrets are read here.

// The public GitHub Pages site. Not personal: it is the repository owner's public Pages address.
export const PAGES_ORIGIN = 'https://simonh1982.github.io';

const DEFAULT_PORT = 3000;
const DEFAULT_IDLE_TIMEOUT_MIN = 30; // must match the GitHub Codespaces idle-timeout setting
const DEFAULT_RATE_LIMIT_PER_MIN = 120;
const DEFAULT_AI_DAILY_CEILING = 300;
// "idk"-style answers in one conversation before replies get shorter (build spec §34; a setting)
const DEFAULT_DISENGAGE_AFTER = 3;

// How long things are kept (build spec §32.2; A-008, A-010). The clean-ups that apply these are
// WP-123; Settings' "What the app knows about you" shows them now (WP-121, owner's choice C1).
export const RETENTION_DAYS = Object.freeze({
  afterTaskDone: 30, // chats, photos and files, and attached source copies linked to a task: from when it's first submitted or done
  noTask: 60, // the same, linked to no task: from when they were last used or received
});

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig(env = process.env) {
  const port = env.PORT === '0' ? 0 : positiveInt(env.PORT, DEFAULT_PORT);
  const codespaceName = env.CODESPACE_NAME || '';
  const forwardingDomain = env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || '';
  return Object.freeze({
    port,
    host: env.HOST || '0.0.0.0',
    idleTimeoutMin: positiveInt(env.IDLE_TIMEOUT_MIN, DEFAULT_IDLE_TIMEOUT_MIN),
    // localhost origins are accepted only when DEV_ORIGINS=1 (local front-end testing)
    devOrigins: env.DEV_ORIGINS === '1',
    jsonBodyLimit: 256 * 1024,
    uploadBodyLimit: 8 * 1024 * 1024,
    // safety nets (blueprint §3.5, §7.12): requests per pass per minute, and AI requests per UK day
    rateLimitPerMin: positiveInt(env.RATE_LIMIT_PER_MIN, DEFAULT_RATE_LIMIT_PER_MIN),
    aiDailyCeiling: positiveInt(env.AI_DAILY_CEILING, DEFAULT_AI_DAILY_CEILING),
    disengageAfter: positiveInt(env.DISENGAGE_AFTER, DEFAULT_DISENGAGE_AFTER),
    codespaceName,
    publicUrl: codespaceName && forwardingDomain
      ? `https://${codespaceName}-${port || DEFAULT_PORT}.${forwardingDomain}`
      : '',
  });
}

const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/**
 * True if the browser origin may call the API.
 * @param {string | undefined} origin
 * @param {{ devOrigins: boolean }} config
 */
export function isAllowedOrigin(origin, config) {
  if (!origin) return false;
  if (origin === PAGES_ORIGIN) return true;
  return config.devOrigins && LOCALHOST.test(origin);
}
