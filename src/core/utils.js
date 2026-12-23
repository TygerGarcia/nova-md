// Pure helpers — no WhatsApp, no globals. Easy to test, used by every plugin.
export const sleep = (ms) => new Promise(r => setTimeout(r, ms))
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
export const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min
export const shuffle = (arr) => { const a=[...arr]; for (let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]} return a }
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
export const truncate = (s, n = 3500) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s }
export const digitsOf = (jid = '') => String(jid).split('@')[0].split(':')[0].replace(/\D/g, '')
export const userPart = (jid = '') => String(jid).split('@')[0].split(':')[0]
export const isGroupJid = (jid = '') => String(jid).endsWith('@g.us')
export const toUserJid = (input = '') => { const d = String(input).replace(/\D/g, ''); return d ? `${d}@s.whatsapp.net` : '' }
export const mention = (jid = '') => `@${digitsOf(jid) || userPart(jid)}`
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function fmtBytes(n = 0) {
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0; let v = Number(n) || 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]}`
}
export function fmtDuration(ms) {
  ms = Math.max(0, Math.floor(ms / 1000)); const d = Math.floor(ms / 86400); const h = Math.floor(ms % 86400 / 3600); const m = Math.floor(ms % 3600 / 60); const s = ms % 60
  const p = []
  if (d) p.push(`${d}d`); if (h) p.push(`${h}h`); if (m) p.push(`${m}m`); if (!p.length || s) p.push(`${s}s`)
  return p.join(' ')
}
export function timeAgo(ts) {
  const diff = Date.now() - (Number(ts) || Date.now()); const s = Math.floor(diff / 1000)
  if (s < 5) return 'just now'; if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}
export const progressBar = (pct, len = 16) => {
  const n = Math.round(clamp(pct, 0, 1) * len)
  return '▰'.repeat(n) + '▱'.repeat(len - n)
}
export const dateKey = (d = new Date()) => d.toISOString().slice(0, 10)

// "10s", "5m", "1h30m", "2d", "90" (defaultUnit applies to a bare number)
export function parseDuration(str, { defaultUnit = 'm', maxMs = 30 * 86400e3 } = {}) {
  if (str == null || str === '') return null
  if (typeof str === 'number') return str > 0 ? Math.min(str, maxMs) : null
  const s = String(str).trim().toLowerCase().replace(/^in\s+/, '')
  if (/^\d+(\.\d+)?$/.test(s)) return Math.min(parseFloat(s) * unitMs(defaultUnit), maxMs)
  const mult = { ms: 1, s: 1e3, sec: 1e3, secs: 1e3, m: 6e4, min: 6e4, mins: 6e4, h: 36e5, hr: 36e5, hrs: 36e5, d: 864e5, day: 864e5, days: 864e5, w: 6048e5 }
  let total = 0; let matched = false
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(ms|secs?|s|mins?|m|hrs?|h|days?|d|w)/g)) { total += parseFloat(m[1]) * mult[m[2]]; matched = true }
  if (!matched || total <= 0) return null
  return Math.min(Math.round(total), maxMs)
}
const unitMs = (u) => ({ ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[u] || 6e4)

// Deterministic 0..1 from a string — same pair always gives the same "ship %".
export function hashRatio(str) {
  let h = 2166136261
  for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) }
  return ((h >>> 0) % 10000) / 10000
}

export async function fetchJson(url, { timeout = 15000, headers = {} } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'nova-md/1.0', ...headers }, signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`)
  return res.json()
}
export async function fetchBuffer(url, { timeout = 30000, headers = {} } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'nova-md/1.0', ...headers }, signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`)
  return Buffer.from(await res.arrayBuffer())
}

// ---- Safe calculator: tokenizer + recursive-descent parser (never eval) ----
export function calc(expr) {
  const raw = String(expr || '').trim()
  if (!raw || raw.length > 200) throw new Error('Expression too long or empty')
  if (!/^[0-9a-zA-Z+\-*/%^().,\s]+$/.test(raw)) throw new Error('Unsupported characters')
  const tokens = raw.match(/\d+(?:\.\d+)?|[a-zA-Z]+|[+\-*/%^(),]/g) || []
  const funcs = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, tan: Math.tan, log: Math.log10, ln: Math.log, exp: Math.exp }
  const consts = { pi: Math.PI, e: Math.E }
  let pos = 0
  const peek = () => tokens[pos]; const next = () => tokens[pos++]
  function parseExpr() { let v = parseTerm(); while (peek() === '+' || peek() === '-') { const op = next(); const r = parseTerm(); v = op === '+' ? v + r : v - r } return v }
  function parseTerm() { let v = parsePow(); while (peek() === '*' || peek() === '/' || peek() === '%') { const op = next(); const r = parsePow(); if (op === '/' && r === 0) throw new Error('Division by zero'); if (op === '%' && r === 0) throw new Error('Modulo by zero'); v = op === '*' ? v * r : op === '/' ? v / r : v % r } return v }
  function parsePow() { let v = parseUnary(); if (peek() === '^') { next(); v = Math.pow(v, parsePow()) } return v }
  function parseUnary() { if (peek() === '-') { next(); return -parseUnary() } if (peek() === '+') { next(); return parseUnary() } return parseAtom() }
  function parseAtom() {
    const t = next()
    if (t === undefined) throw new Error('Unexpected end of expression')
    if (t === '(') { const v = parseExpr(); if (next() !== ')') throw new Error('Missing closing parenthesis'); return v }
    if (/^[a-zA-Z]+$/.test(t)) {
      const name = t.toLowerCase()
      if (name in consts) return consts[name]
      if (name in funcs) {
        if (next() !== '(') throw new Error(`Function ${name} needs arguments like ${name}(x)`)
        const args = [parseExpr()]; while (peek() === ',') { next(); args.push(parseExpr()) }
        if (next() !== ')') throw new Error('Missing closing parenthesis')
        return funcs[name](...args)
      }
      throw new Error(`Unknown name: ${t}`)
    }
    const v = Number(t); if (Number.isNaN(v)) throw new Error(`Bad token: ${t}`); return v
  }
  const out = parseExpr()
  if (pos !== tokens.length) throw new Error('Could not parse the whole expression')
  if (!Number.isFinite(out)) throw new Error('Result is not finite')
  return out
}

export const fmtNum = (n) => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return String(n)
  const r = Math.round(n * 1e6) / 1e6
  return Number.isInteger(r) ? r.toLocaleString('en-US') : String(r)
}
