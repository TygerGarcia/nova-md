// NOVA custom API server — zero-dependency HTTP API used by the bot itself
// (QR generation, stickers…) and by any external app on this machine.
// Binds 127.0.0.1 by default. Set NOVA_API_KEY to protect mutating/expensive
// routes with the `x-api-key` header. All responses: { ok, data } / { ok:false, error }.
import http from 'http'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import QRCode from 'qrcode'
import { calc, fmtNum, parseDuration, fetchBuffer, truncate } from '../core/utils.js'
import { weather, wikiSummary, convertCurrency, translateText, shortUrl, catPic, dogPic, waifuPic, randomMeme, commonsImages } from '../lib/api.js'
import { ytSearch, downloadYt, isUrl } from '../lib/downloader.js'
import { bufferToSticker, audioEffect, toMp3, imageFilter, textToImage, audioFxNames, imageFilterNames } from '../lib/media.js'
import { askAI } from '../lib/ai.js'
import { buildMenu } from '../plugins/core.js'
import { applyFont } from '../plugins/tools.js'

export const ENDPOINTS = [
  ['GET', '/health', 'Health + uptime'],
  ['GET', '/api/status', 'Bot status (dashboard data)'],
  ['GET', '/api/plugins', 'Plugin list'],
  ['GET', '/api/commands?tag=Games', 'Commands (optionally by category)'],
  ['GET', '/api/menu?category=Games&style=detailed', 'Generated WhatsApp menu text'],
  ['GET', '/api/stats', 'Usage stats'],
  ['GET', '/api/calc?expr=2%2B3*4', 'Safe calculator'],
  ['GET', '/api/weather?city=Delhi', 'Weather (Open-Meteo)'],
  ['GET', '/api/wiki?q=quantum', 'Wikipedia summary'],
  ['GET', '/api/currency?amount=10&from=USD&to=INR', 'Currency conversion'],
  ['GET', '/api/translate?text=hello&to=es', 'Translate text'],
  ['GET', '/api/short?url=https://…', 'Shorten a URL'],
  ['GET', '/api/qr?text=hello', 'QR code PNG (locally generated)'],
  ['GET', '/api/textimg?text=NOVA', 'Text-to-image PNG'],
  ['GET', '/api/font?style=bold&text=hello', 'Fancy unicode font text'],
  ['POST', '/api/hash {text}', 'SHA-256 hash'],
  ['GET', '/api/youtube/search?q=lofi', 'YouTube search (yt-dlp)'],
  ['POST', '/api/download {url,audio} 🔑', 'Download media → file token URL'],
  ['GET', '/api/files/:token', 'Fetch a downloaded file'],
  ['POST', '/api/sticker {mediaBase64|url,isVideo} 🔑', 'Make a WhatsApp sticker (webp base64)'],
  ['GET', '/api/sticker/from-url?url=… 🔑', 'Make a sticker from an image URL (binary webp)'],
  ['POST', '/api/audio/fx {mediaBase64,fx} 🔑', `Audio effect (${audioFxNames.join('/')})`],
  ['POST', '/api/audio/mp3 {mediaBase64} 🔑', 'Convert audio/video to MP3 base64'],
  ['POST', '/api/image/filter {mediaBase64,filter} 🔑', `Image filter (${imageFilterNames.join('/')}) base64`],
  ['POST', '/api/ai {prompt,userJid?,history?} 🔑', 'MindChain AI chat'],
  ['GET', '/api/users/:jid', 'User profile/economy record'],
  ['POST', '/api/users/:jid/coins {delta} 🔑', 'Adjust a user\'s coins'],
  ['POST', '/api/users/:jid/premium {days|lifetime|remove} 🔑', 'Manage premium'],
  ['GET', '/api/reminders?userJid=…', 'List reminders'],
  ['POST', '/api/reminders {chatJid,userJid,text,inMs} 🔑', 'Create a reminder'],
  ['DELETE', '/api/reminders/:id 🔑', 'Cancel a reminder'],
  ['GET', '/api/pics/cat|dog|waifu|meme', 'Random picture URLs'],
  ['GET', '/api/imgsearch?q=…', 'Free image search (Wikimedia)'],
  ['GET', '/api/openapi.json', 'OpenAPI description'],
]

const FILE_DIR = path.join(os.tmpdir(), 'nova-api')
fs.mkdirSync(FILE_DIR, { recursive: true })

export function createApiServer({ store, registry, config, connectionState = () => 'unknown', port = null, host = null } = {}) {
  const apiCfg = config.api || {}
  const listenPort = port ?? apiCfg.port ?? 8791
  const listenHost = host ?? apiCfg.host ?? '127.0.0.1'
  const apiKey = apiCfg.key || ''
  const startedAt = Date.now()
  const cache = new Map()
  const files = new Map() // token -> {path,name,mime,expiresAt}
  const rate = new Map()

  const sendJson = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)) }
  const ok = (res, data, status = 200) => sendJson(res, status, { ok: true, data })
  const fail = (res, status, e) => sendJson(res, status, { ok: false, error: truncate(e?.message || String(e), 500) })
  const sendBuf = (res, buf, type, name = '') => {
    res.writeHead(200, { 'content-type': type, 'content-length': buf.length, ...(name ? { 'content-disposition': `attachment; filename="${name.replace(/"/g, '')}"` } : {}) })
    res.end(buf)
  }
  function requireKey(req, res) {
    if (!apiKey) return true
    const got = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    if (got === apiKey) return true
    fail(res, 401, new Error('Unauthorized — send x-api-key header'))
    return false
  }
  function rateLimit(req, group, maxPerMin = 30) {
    const now = Date.now(); const key = `${req.socket.remoteAddress || '?'}|${group}`
    const arr = (rate.get(key) || []).filter(t => now - t < 60000)
    if (arr.length >= maxPerMin) return false
    arr.push(now); rate.set(key, arr)
    if (rate.size > 2000) for (const [k, v] of rate) if (!v.length || now - v[v.length - 1] > 120000) rate.delete(k)
    return true
  }
  async function cached(key, ttlMs, fn) {
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.value
    const value = await fn()
    cache.set(key, { at: Date.now(), value })
    return value
  }
  function readBody(req, limit = 16 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0
      req.on('data', (c) => { size += c.length; if (size > limit) { req.destroy(); reject(new Error('Request body too large')) } else chunks.push(c) })
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        if (!raw) return resolve({})
        try { resolve(JSON.parse(raw)) } catch { reject(new Error('Invalid JSON body')) }
      })
      req.on('error', reject)
    })
  }
  function decodeMedia(body) {
    const b64 = body.mediaBase64 || body.bufferBase64 || body.base64
    if (!b64) throw new Error('Send mediaBase64 (base64-encoded media)')
    const buf = Buffer.from(String(b64), 'base64')
    if (!buf.length || buf.length > 12 * 1024 * 1024) throw new Error('Media is empty or over 12MB')
    return buf
  }
  async function mediaFromBody(body) {
    if (body.mediaBase64 || body.bufferBase64 || body.base64) return decodeMedia(body)
    if (body.url && isUrl(body.url)) {
      const buf = await fetchBuffer(body.url, { timeout: 30000 })
      if (buf.length > 12 * 1024 * 1024) throw new Error('Remote media over 12MB')
      return buf
    }
    throw new Error('Send mediaBase64 or a valid url')
  }
  function sweepFiles() {
    const now = Date.now()
    for (const [token, f] of files) if (f.expiresAt < now) { files.delete(token); fs.promises.unlink(f.path).catch(() => {}) }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${listenHost}`)
      const p = url.pathname; const q = url.searchParams; const method = req.method || 'GET'
      const body = method === 'POST' ? await readBody(req) : {}

      // ---- meta ----
      if (p === '/health' && method === 'GET') return ok(res, { ok: true, uptimeMs: Date.now() - startedAt, connection: connectionState(), version: config.version })
      if (p === '/api' && method === 'GET') {
        const rows = ENDPOINTS.map(([m, path, d]) => `<tr><td><code>${m}</code></td><td><code>${path}</code></td><td>${d}</td></tr>`).join('')
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(`<!doctype html><title>${config.botName} API</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:system-ui;margin:24px;background:#0f0a1f;color:#eee}h1{color:#b7a6ff}table{border-collapse:collapse}td{padding:6px 12px;border-bottom:1px solid #35245e}code{color:#ffd479}</style><h1>⚡ ${config.botName} custom API</h1><p>🔑 = needs NOVA_API_KEY header when a key is configured. See <code>/api/openapi.json</code>.</p><table>${rows}</table>`)
      }
      if (p === '/api/openapi.json' && method === 'GET') {
        const paths = {}
        for (const [m, path, d] of ENDPOINTS) {
          const clean = path.split(' ')[0].replace(/:(\w+)/g, '{$1}')
          paths[clean] = { ...(paths[clean] || {}), [m.toLowerCase()]: { summary: d, responses: { 200: { description: 'OK' } } } }
        }
        return ok(res, { openapi: '3.0.0', info: { title: `${config.botName} API`, version: config.version }, paths })
      }
      if (p === '/api/status' && method === 'GET') {
        const s = store.data
        return ok(res, {
          bot: s.settings.botName || config.botName, version: config.version, uptimeMs: Date.now() - startedAt,
          mode: s.settings.mode, connection: connectionState(), commandsServed: s.stats.commands,
          users: Object.keys(s.users).length, groups: Object.keys(s.groups).length, chats: Object.keys(s.chats).length,
          plugins: registry.plugins.length, commands: registry.list().length,
          topCommands: Object.entries(s.stats.perCommand).sort((a, b) => b[1] - a[1]).slice(0, 10),
        })
      }
      if (p === '/api/plugins' && method === 'GET') return ok(res, registry.plugins)
      if (p === '/api/commands' && method === 'GET') {
        const tag = q.get('tag'); let list = registry.list()
        if (tag) list = list.filter(c => (c.tags || []).some(t => t.toLowerCase() === tag.toLowerCase()))
        return ok(res, list.map(c => ({ name: c.name, aliases: c.aliases, tags: c.tags, desc: c.desc || '', premiumOnly: !!c.premiumOnly, ownerOnly: !!c.ownerOnly })))
      }
      if (p === '/api/menu' && method === 'GET') {
        const jid = q.get('userJid') || ''
        const fakeCtx = { store, config, registry, sender: jid || undefined, user: jid ? store.data.users[jid] : undefined, startedAt }
        return ok(res, { text: buildMenu(fakeCtx, { category: q.get('category') || undefined, style: q.get('style') || undefined, command: q.get('command') || undefined }) })
      }
      if (p === '/api/stats' && method === 'GET') return ok(res, { ...store.data.stats, perCommandTop: Object.entries(store.data.stats.perCommand).sort((a, b) => b[1] - a[1]).slice(0, 20) })

      // ---- simple GET tools ----
      if (p === '/api/calc' && (method === 'GET' || method === 'POST')) {
        const expr = q.get('expr') || body.expr || ''
        return ok(res, { expr, result: fmtNum(calc(expr)) })
      }
      if (p === '/api/weather' && method === 'GET') { const city = q.get('city'); if (!city) throw new Error('?city= required'); return ok(res, { text: await cached(`wx:${city.toLowerCase()}`, 600000, () => weather(city)) }) }
      if (p === '/api/wiki' && method === 'GET') { const query = q.get('q'); if (!query) throw new Error('?q= required'); return ok(res, await cached(`wiki:${query.toLowerCase()}`, 3600000, () => wikiSummary(query))) }
      if (p === '/api/currency' && method === 'GET') return ok(res, { text: await convertCurrency(Number(q.get('amount') || 1), q.get('from') || 'USD', q.get('to') || 'INR') })
      if (p === '/api/translate' && method === 'GET') { const t = q.get('text'); if (!t) throw new Error('?text= required'); return ok(res, { text: await translateText(t, q.get('to') || 'en') }) }
      if (p === '/api/short' && method === 'GET') { const u = q.get('url'); if (!isUrl(u)) throw new Error('?url=https://… required'); return ok(res, { url: await shortUrl(u) }) }
      if (p === '/api/qr' && method === 'GET') {
        const text = q.get('text'); if (!text) throw new Error('?text= required')
        const size = Math.min(1024, Math.max(128, Number(q.get('size') || 512)))
        const buf = await QRCode.toBuffer(text, { width: size, margin: 2 })
        return sendBuf(res, buf, 'image/png')
      }
      if (p === '/api/textimg' && method === 'GET') {
        const text = q.get('text'); if (!text) throw new Error('?text= required')
        if (!rateLimit(req, 'textimg', 20)) return fail(res, 429, new Error('Rate limited'))
        return sendBuf(res, await textToImage(text), 'image/png')
      }
      if (p === '/api/font' && method === 'GET') {
        const out = applyFont((q.get('style') || 'bold').toLowerCase(), q.get('text') || '')
        if (!out) throw new Error('style must be bold|italic|mono|script')
        return ok(res, { text: out })
      }
      if (p === '/api/hash' && method === 'POST') { const t = body.text ?? q.get('text') ?? ''; return ok(res, { sha256: crypto.createHash('sha256').update(String(t)).digest('hex') }) }
      if (p === '/api/youtube/search' && method === 'GET') {
        const query = q.get('q'); if (!query) throw new Error('?q= required')
        if (!rateLimit(req, 'ytsearch', 20)) return fail(res, 429, new Error('Rate limited'))
        return ok(res, { results: await ytSearch(query, Math.min(10, Number(q.get('limit') || 5))) })
      }
      if (p === '/api/imgsearch' && method === 'GET') { const query = q.get('q'); if (!query) throw new Error('?q= required'); return ok(res, { images: await cached(`img:${query.toLowerCase()}`, 1800000, () => commonsImages(query, Math.min(10, Number(q.get('limit') || 3)))) }) }
      const pic = p.match(/^\/api\/pics\/(cat|dog|waifu|meme)$/)
      if (pic && method === 'GET') {
        const kind = pic[1]
        const url = await cached(`pic:${kind}`, 60000, async () => kind === 'cat' ? catPic() : kind === 'dog' ? dogPic() : kind === 'waifu' ? waifuPic() : (await randomMeme())?.url)
        if (!url) throw new Error('Picture upstream unavailable')
        return ok(res, { url })
      }

      // ---- media generation (key + rate limited) ----
      if (p === '/api/sticker' && method === 'POST') {
        if (!requireKey(req, res)) return
        if (!rateLimit(req, 'sticker', 20)) return fail(res, 429, new Error('Rate limited'))
        const buf = await mediaFromBody(body)
        const out = await bufferToSticker(buf, { isVideo: !!body.isVideo })
        return ok(res, { stickerBase64: out.toString('base64'), mime: 'image/webp', sizeBytes: out.length })
      }
      if (p === '/api/sticker/from-url' && method === 'GET') {
        if (!requireKey(req, res)) return
        const u = q.get('url'); if (!isUrl(u)) throw new Error('?url=https://… required')
        if (!rateLimit(req, 'sticker', 20)) return fail(res, 429, new Error('Rate limited'))
        const buf = await fetchBuffer(u, { timeout: 30000 })
        return sendBuf(res, await bufferToSticker(buf, { isVideo: q.get('video') === '1' }), 'image/webp', 'sticker.webp')
      }
      if (p === '/api/audio/fx' && method === 'POST') {
        if (!requireKey(req, res)) return
        if (!rateLimit(req, 'audiofx', 20)) return fail(res, 429, new Error('Rate limited'))
        const out = await audioEffect(decodeMedia(body), String(body.fx || 'bass'))
        return ok(res, { audioBase64: out.toString('base64'), mime: 'audio/ogg', sizeBytes: out.length })
      }
      if (p === '/api/audio/mp3' && method === 'POST') {
        if (!requireKey(req, res)) return
        const out = await toMp3(decodeMedia(body))
        return ok(res, { audioBase64: out.toString('base64'), mime: 'audio/mpeg', sizeBytes: out.length })
      }
      if (p === '/api/image/filter' && method === 'POST') {
        if (!requireKey(req, res)) return
        const out = await imageFilter(decodeMedia(body), String(body.filter || 'grayscale'))
        return ok(res, { imageBase64: out.toString('base64'), mime: 'image/jpeg', sizeBytes: out.length })
      }

      // ---- downloads with file tokens ----
      if (p === '/api/download' && method === 'POST') {
        if (!requireKey(req, res)) return
        if (!rateLimit(req, 'download', 10)) return fail(res, 429, new Error('Rate limited'))
        if (!isUrl(body.url || '') && !body.query) throw new Error('Send {url} or {query}')
        const r = await downloadYt(body.query && !isUrl(body.url || '') ? body.query : body.url, { audio: !!body.audio, maxMB: config.limits.maxDownloadMB })
        sweepFiles()
        const token = crypto.randomUUID()
        const ext = (r.ext || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin'
        const filePath = path.join(FILE_DIR, `${token}.${ext}`)
        await fs.promises.writeFile(filePath, r.buffer)
        const expiresAt = Date.now() + 600000
        files.set(token, { path: filePath, name: r.fileName || `download.${ext}`, mime: body.audio ? 'audio/mpeg' : 'video/mp4', expiresAt })
        return ok(res, { downloadUrl: `/api/files/${token}`, fileName: r.fileName, sizeBytes: r.buffer.length, sourceUrl: r.url, expiresAt })
      }
      const fileMatch = p.match(/^\/api\/files\/([a-z0-9-]+)$/i)
      if (fileMatch && method === 'GET') {
        sweepFiles()
        const f = files.get(fileMatch[1])
        if (!f) throw new Error('File not found or expired')
        const buf = await fs.promises.readFile(f.path)
        return sendBuf(res, buf, f.mime, f.name)
      }
      if (fileMatch && method === 'DELETE') {
        if (!requireKey(req, res)) return
        const f = files.get(fileMatch[1]); if (f) { files.delete(fileMatch[1]); fs.promises.unlink(f.path).catch(() => {}) }
        return ok(res, { deleted: !!f })
      }

      // ---- AI ----
      if (p === '/api/ai' && method === 'POST') {
        if (!requireKey(req, res)) return
        if (!rateLimit(req, 'ai', 30)) return fail(res, 429, new Error('Rate limited'))
        if (!body.prompt) throw new Error('Send {prompt}')
        const r = await askAI({ store, config, userJid: body.userJid || null, prompt: String(body.prompt), pushName: body.pushName || '', history: body.history || null })
        return ok(res, { answer: r.answer, provider: r.provider, history: body.userJid ? undefined : r.history })
      }

      // ---- users / economy ----
      const userMatch = p.match(/^\/api\/users\/(.+)$/)
      if (userMatch && method === 'GET' && !p.includes('/coins') && !p.includes('/premium')) {
        const jid = decodeURIComponent(userMatch[1])
        const u = store.data.users[jid]
        if (!u) throw new Error('User not found')
        return ok(res, { jid: u.jid, name: u.name, coins: u.coins, xp: u.xp, level: u.level, premiumUntil: u.premiumUntil, inventory: u.inventory, cmdCount: u.cmdCount })
      }
      const coinsMatch = p.match(/^\/api\/users\/(.+)\/coins$/)
      if (coinsMatch && method === 'POST') {
        if (!requireKey(req, res)) return
        const delta = Math.trunc(Number(body.delta))
        if (!Number.isFinite(delta) || Math.abs(delta) > 10000000) throw new Error('delta must be an integer within ±10,000,000')
        const u = store.ensureUser(decodeURIComponent(coinsMatch[1]))
        u.coins = Math.max(0, u.coins + delta); store.save()
        return ok(res, { jid: u.jid, coins: u.coins })
      }
      const premMatch = p.match(/^\/api\/users\/(.+)\/premium$/)
      if (premMatch && method === 'POST') {
        if (!requireKey(req, res)) return
        const jid = decodeURIComponent(premMatch[1])
        if (body.remove) store.setPremium(jid, 0)
        else if (body.lifetime) store.setPremium(jid, -1)
        else if (Number(body.days) > 0) store.setPremium(jid, Date.now() + Number(body.days) * 86400e3)
        else throw new Error('Send {days}, {lifetime:true} or {remove:true}')
        return ok(res, { jid, premiumUntil: store.data.premium[jid] || 0 })
      }

      // ---- reminders ----
      if (p === '/api/reminders' && method === 'GET') {
        const uid = q.get('userJid')
        return ok(res, { reminders: store.data.scheduled.filter(s => !uid || s.userJid === uid) })
      }
      if (p === '/api/reminders' && method === 'POST') {
        if (!requireKey(req, res)) return
        if (!body.chatJid || !body.userJid || !body.text) throw new Error('Send {chatJid,userJid,text,inMs|runAt}')
        const inMs = Number(body.inMs) || parseDuration(body.in || '', { defaultUnit: 'm' }) || 600000
        const id = store.addSchedule({
          chatJid: String(body.chatJid), userJid: String(body.userJid), text: truncate(String(body.text), 500),
          runAt: Number(body.runAt) > 0 ? Number(body.runAt) : Date.now() + inMs,
          repeatMs: Math.max(0, Number(body.repeatMs) || 0),
        })
        return ok(res, { id }, 201)
      }
      const remMatch = p.match(/^\/api\/reminders\/([\w-]+)$/)
      if (remMatch && method === 'DELETE') {
        if (!requireKey(req, res)) return
        return ok(res, { deleted: store.removeSchedule(remMatch[1]) })
      }

      return fail(res, 404, new Error(`No route ${method} ${p}`))
    } catch (e) {
      const status = /not found/i.test(e.message) ? 404 : /too large|empty or over/i.test(e.message) ? 413 : 400
      return fail(res, status, e)
    }
  })

  return server
}

export function startApiServer(opts) {
  const server = createApiServer(opts)
  const cfg = opts.config.api || {}
  const port = opts.port ?? cfg.port ?? 8791
  const host = opts.host ?? cfg.host ?? '127.0.0.1'
  server.listen(port, host, () => console.log(`[api] http://${host}:${server.address().port} (docs: /api)`))
  return server
}
export default createApiServer
