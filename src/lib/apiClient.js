// Client for NOVA's own custom API server (used inside the bot process).
// Every helper throws on failure so callers can fall back to direct library calls.
import { config as defaultConfig } from '../../config.js'

function base(cfg) { return (cfg?.api?.baseUrl || defaultConfig.api.baseUrl).replace(/\/$/, '') }
function headers(cfg, extra = {}) {
  const h = { ...extra }
  const key = cfg?.api?.key || defaultConfig.api.key
  if (key) h['x-api-key'] = key
  return h
}
async function req(path, { method = 'GET', body = null, cfg = defaultConfig, timeout = 30000, binary = false } = {}) {
  const res = await fetch(base(cfg) + path, {
    method,
    headers: headers(cfg, body ? { 'content-type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  })
  if (binary) { if (!res.ok) throw new Error(`API HTTP ${res.status}`); return Buffer.from(await res.arrayBuffer()) }
  const j = await res.json().catch(() => null)
  if (!res.ok || !j?.ok) throw new Error(j?.error || `API HTTP ${res.status}`)
  return j.data
}
export const apiHealth = (cfg) => req('/health', { cfg, timeout: 4000 })
export const apiQrPng = (text, cfg) => req(`/api/qr?text=${encodeURIComponent(text)}`, { cfg, binary: true, timeout: 15000 })
export const apiSticker = (mediaBase64, isVideo, cfg) => req('/api/sticker', { method: 'POST', cfg, timeout: 120000, body: { mediaBase64, isVideo: !!isVideo } })
export const apiTextImage = (text, cfg) => req(`/api/textimg?text=${encodeURIComponent(text)}`, { cfg, binary: true, timeout: 60000 })
export const apiGet = (path, cfg) => req(path, { cfg })
export const apiPost = (path, body, cfg) => req(path, { method: 'POST', cfg, body, timeout: 120000 })
