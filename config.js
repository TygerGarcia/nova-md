// NOVA MD — central configuration. Everything can be overridden by env vars
// or at runtime (owner: .setprefix / .setname). No phone number is hardcoded.
import { fileURLToPath } from 'url'
import path from 'path'

const root = path.dirname(fileURLToPath(import.meta.url))
try { process.loadEnvFile?.(path.join(root, '.env')) } catch {}
const list = (v) => (v || '').split(/[,\s]+/).map(s => s.replace(/\D/g, '')).filter(Boolean)

// Panel-aware ports: hosting panels (Render/Railway/Heroku…) inject $PORT and
// expect the app on 0.0.0.0:$PORT. Locally we stay on 127.0.0.1:8790/8791.
export function resolvePorts(env = process.env) {
  const panelPort = Number(env.PORT) || 0
  return {
    dashboardPort: Number(env.DASHBOARD_PORT) || panelPort || 8790,
    apiPort: Number(env.API_PORT) || (panelPort ? panelPort + 1 : 8791),
    dashboardHost: env.DASHBOARD_HOST || (panelPort ? '0.0.0.0' : '127.0.0.1'),
    apiHost: env.API_HOST || (panelPort ? '0.0.0.0' : '127.0.0.1'),
  }
}
const ports = resolvePorts()

export const config = {
  root,
  botName: process.env.BOT_NAME || 'NOVA MD',
  version: '1.1.0',
  tagline: 'Modular loaded WhatsApp bot — economy, games, AI, shields & more',
  ownerName: process.env.OWNER_NAME || 'Owner',
  // Comma-separated phone numbers with country code, digits only. e.g. OWNER_NUMBER=919999999999
  owners: list(process.env.OWNER_NUMBER),
  prefixes: (process.env.PREFIXES || '.!#').split('').filter(Boolean),
  sessionDir: process.env.SESSION_DIR || path.join(root, 'session'),
  dbFile: process.env.DB_FILE || path.join(root, 'data', 'db.json'),
  pairNumber: (process.env.PAIR_NUMBER || '').replace(/\D/g, ''),
  // 'code' = pairing-code login (default), 'qr' = QR scan (or pass --qr)
  pairMode: (process.env.PAIR_MODE || 'code').toLowerCase(),
  dashboard: {
    enabled: process.env.DASHBOARD !== '0',
    port: ports.dashboardPort,
    host: ports.dashboardHost,
  },
  // Custom API server (src/api/server.js). Binds localhost only unless API_HOST set.
  // If NOVA_API_KEY is set, mutating/expensive routes need it (x-api-key header).
  api: {
    enabled: process.env.API_ENABLED !== '0',
    port: ports.apiPort,
    host: ports.apiHost,
    key: process.env.NOVA_API_KEY || process.env.API_KEY || '',
    get baseUrl() { return (process.env.API_BASE_URL || `http://${this.host}:${this.port}`).replace(/\/$/, '') },
  },
  limits: {
    maxDownloadMB: Number(process.env.MAX_DOWNLOAD_MB || 64),
    downloadTimeoutSec: 240,
    floodLimit: 9,          // messages…
    floodWindowSec: 10,     // …inside this window triggers a short ignore
    floodMuteSec: 30,
    aiHistoryTurns: 6,
  },
  ai: {
    groqKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    geminiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    openaiKey: process.env.OPENAI_API_KEY || '',
    openaiBase: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  },
  security: {
    // Owner shell/eval are OFF unless you explicitly opt in on your own server.
    enableEval: process.env.ENABLE_EVAL === '1',
    enableExec: process.env.ENABLE_EXEC === '1',
  },
  links: {
    support: process.env.SUPPORT_LINK || '',
    channel: process.env.CHANNEL_LINK || '',
  },
  // Display order for the generated menu.
  tagOrder: ['Core', 'AI', 'Admin', 'Economy', 'Games', 'Downloader', 'Converter', 'Tools', 'Search', 'Fun', 'Reminder', 'Owner'],
}

export const digitsOf = (jid = '') => String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
export const isOwnerJid = (jid = '') => {
  const d = digitsOf(jid)
  if (!d) return false
  return config.owners.some(o => d === o || d.endsWith(o) || o.endsWith(d))
}
export default config
