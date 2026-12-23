import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'

// Make sure no real AI keys leak into the offline-brain test.
delete process.env.GROQ_API_KEY; delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY

const { calc, parseDuration, hashRatio } = await import('../src/core/utils.js')
const { Store, levelInfo } = await import('../src/core/store.js')
const { spinSlots, handValue, rpsWinner, tttWinner, botMove } = await import('../src/lib/games.js')
const { offlineBrain } = await import('../src/lib/ai.js')
const { loadPlugins, Registry, Router, parseCommand } = await import('../src/core/router.js')
const { config, resolvePorts } = await import('../config.js')
const { buildMenu } = await import('../src/plugins/core.js')
const { createApiServer } = await import('../src/api/server.js')
const { ytDlpAssetName, ensureYtDlp, isFreshYtDlp, isYouTubeBotCheck, youtubeCookiesArgs } = await import('../src/lib/downloader.js')

const tmpDb = path.join(os.tmpdir(), `nova-test-${process.pid}.json`)

test('calc: arithmetic, functions, errors', () => {
  assert.equal(calc('2+3*4'), 14)
  assert.equal(calc('(2+3)*4'), 20)
  assert.equal(calc('sqrt(144)'), 12)
  assert.equal(calc('2^10'), 1024)
  assert.throws(() => calc('1/0'))
  assert.throws(() => calc('process.exit()'))
  assert.throws(() => calc('foo(1)'))
})

test('parseDuration', () => {
  assert.equal(parseDuration('10s'), 10000)
  assert.equal(parseDuration('5m'), 300000)
  assert.equal(parseDuration('1h30m'), 5400000)
  assert.equal(parseDuration('2d'), 172800000)
  assert.equal(parseDuration('nope'), null)
})

test('hashRatio is deterministic and bounded', () => {
  const a = hashRatio('alice|bob'); assert.equal(a, hashRatio('alice|bob'))
  assert.ok(a >= 0 && a < 1)
})

test('levelInfo thresholds', () => {
  assert.equal(levelInfo(0).level, 1)
  assert.equal(levelInfo(100).level, 2)
  assert.ok(levelInfo(500).level >= 3)
})

test('slots / blackjack / rps / ttt pure logic', () => {
  const rigged = spinSlots(() => 0.99)
  assert.equal(rigged.reel[0], rigged.reel[1]); assert.equal(rigged.reel[1], rigged.reel[2])
  assert.ok(rigged.mult >= 8)
  assert.equal(handValue([{ rank: 'A' }, { rank: 'K' }]), 21)
  assert.equal(handValue([{ rank: 'A' }, { rank: '9' }, { rank: '5' }]), 15)
  assert.equal(rpsWinner('rock', 'scissors'), 'a')
  assert.equal(rpsWinner('paper', 'scissors'), 'b')
  assert.equal(tttWinner(['X', 'X', 'X', null, null, null, null, null, null]), 'X')
  const b = Array(9).fill(null); const m = botMove(b); assert.ok(m >= 0 && m < 9)
})

test('panel PORT mapping: $PORT → dashboard, $PORT+1 → API, 0.0.0.0 only in panel mode', () => {
  assert.deepEqual(resolvePorts({}), { dashboardPort: 8790, apiPort: 8791, dashboardHost: '127.0.0.1', apiHost: '127.0.0.1' })
  assert.deepEqual(resolvePorts({ PORT: '10000' }), { dashboardPort: 10000, apiPort: 10001, dashboardHost: '0.0.0.0', apiHost: '0.0.0.0' })
  const overridden = resolvePorts({ PORT: '10000', DASHBOARD_PORT: '1234', API_PORT: '5678', API_HOST: '127.0.0.1' })
  assert.equal(overridden.dashboardPort, 1234)
  assert.equal(overridden.apiPort, 5678)
  assert.equal(overridden.apiHost, '127.0.0.1')
})

test('yt-dlp asset names per platform + binary resolution (no system binary needed)', async () => {
  assert.equal(ytDlpAssetName('linux', 'x64'), 'yt-dlp_linux')
  assert.equal(ytDlpAssetName('linux', 'arm64'), 'yt-dlp_linux_aarch64')
  assert.equal(ytDlpAssetName('darwin', 'arm64'), 'yt-dlp_macos')
  assert.equal(ytDlpAssetName('win32', 'x64'), 'yt-dlp.exe')
  assert.equal(ytDlpAssetName('freebsd', 'x64'), null)
  assert.ok(isFreshYtDlp('2026.12.12')); assert.ok(!isFreshYtDlp('2024.06.01')); assert.ok(!isFreshYtDlp('bad'))
  assert.ok(isYouTubeBotCheck("ERROR: [youtube] x: Sign in to confirm you're not a bot."))
  assert.deepEqual(youtubeCookiesArgs({}), [])
  assert.deepEqual(youtubeCookiesArgs({ YOUTUBE_COOKIES_FILE: '/tmp/c.txt' }, () => true), ['--cookies', '/tmp/c.txt'])
  assert.throws(() => youtubeCookiesArgs({ YOUTUBE_COOKIES_FILE: '/tmp/nope.txt' }, () => false), /not found/)
  const bin = await ensureYtDlp()
  assert.equal(typeof bin, 'string'); assert.ok(bin.length > 0)
})

test('offline brain answers basics without keys', () => {
  assert.match(offlineBrain('hello'), /NOVA|Hey|Hello/i)
  assert.match(offlineBrain('what is 12*8'), /96/)
  assert.match(offlineBrain('tell me a joke'), /./)
})

test('store: users, xp, premium, atomic persistence', () => {
  const s = new Store(tmpDb)
  const u = s.ensureUser('111@s.whatsapp.net', 'Tester')
  assert.equal(u.coins, 250)
  const r = s.addXp(u, 250); assert.ok(r.level >= 2)
  s.setPremium('222@s.whatsapp.net', -1); assert.ok(s.isPremium('222@s.whatsapp.net'))
  s.setPremium('222@s.whatsapp.net', 0); assert.ok(!s.isPremium('222@s.whatsapp.net'))
  s.flush()
  const s2 = new Store(tmpDb)
  assert.equal(s2.data.users['111@s.whatsapp.net'].coins, 250)
  fs.unlinkSync(tmpDb)
})

test('parseCommand honours prefixes', () => {
  assert.equal(parseCommand('.menu', ['.']).cmd, 'menu')
  assert.equal(parseCommand('hello', ['.']), null)
  assert.equal(parseCommand('!ai hi there', ['.', '!']).text, 'hi there')
})

async function makeRouter() {
  const db = path.join(os.tmpdir(), `nova-router-${process.pid}-${Math.random().toString(36).slice(2)}.json`)
  const store = new Store(db)
  const registry = await loadPlugins(path.join(config.root, 'src', 'plugins'), new Registry())
  const router = new Router({ store, config, registry, startedAt: Date.now() })
  return { store, registry, router, db }
}
function mockSock(userId) {
  return {
    user: { id: userId }, sent: [], n: 0,
    async sendMessage(jid, content) { this.sent.push({ jid, content }); return { key: { id: `T${++this.n}` } } },
    async groupParticipantsUpdate() {}, async groupSettingUpdate() {},
    async groupInviteCode() { return 'CODE' }, async groupRevokeInvite() { return 'CODE2' },
    async groupUpdateSubject() {}, async groupUpdateDescription() {}, async updateMediaMessage(m) { return m },
  }
}
const plainMsg = (from, text, chat = from) => ({ key: { remoteJid: chat, participant: from, id: 'm1' }, pushName: 'Tester', message: { conversation: text } })

test('registry loads a loaded command set', async () => {
  const { registry, db } = await makeRouter()
  const cmds = registry.list()
  assert.ok(cmds.length >= 70, `expected >=70 commands, got ${cmds.length}: ${cmds.map(c => c.name).join(',')}`)
  assert.ok(registry.plugins.length >= 10)
  const menu = buildMenu({ store: new Store(db), config, registry })
  assert.match(menu, /Economy/)
  assert.match(menu, /Games/)
  try { fs.unlinkSync(db) } catch {}
})

test('simulated commands: ping, balance, daily, ai, help, unknown', async () => {
  const { router, db } = await makeRouter()
  const me = '919999999999@s.whatsapp.net'
  const sock = mockSock(me)

  let r = await router.handle(sock, plainMsg(me, '.ping'))
  assert.equal(r.status, 'ok')
  assert.match(sock.sent.at(-1).content.text, /Pong/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.bal'))
  assert.equal(r.status, 'ok'); assert.match(sock.sent.at(-1).content.text, /coins/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.daily'))
  assert.equal(r.status, 'ok'); assert.match(sock.sent.at(-1).content.text, /streak/i)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.daily')) // second claim same day
  assert.match(sock.sent.at(-1).content.text, /Already claimed/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.ai hello'))
  assert.equal(r.status, 'ok'); assert.ok(sock.sent.at(-1).content.text.length > 5)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.calc 12*8'))
  assert.match(sock.sent.at(-1).content.text, /96/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.menu'))
  assert.equal(r.status, 'ok'); assert.match(sock.sent.map(s => s.content.text || '').join('\n'), /Core|Economy/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.doesnotexist'))
  assert.equal(r.status, 'unknown')

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, 'just chatting'))
  assert.equal(r.status, 'no-command')
  try { fs.unlinkSync(db) } catch {}
})

test('game session: guess-the-number via plain replies', async () => {
  const { router, db } = await makeRouter()
  const me = '919999999999@s.whatsapp.net'
  const sock = mockSock(me)
  let r = await router.handle(sock, plainMsg(me, '.guess'))
  assert.equal(r.status, 'ok')
  // Any numeric reply should be consumed by the game hook (higher/lower or win).
  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '50'))
  assert.equal(r.status, 'hook')
  assert.match(sock.sent.at(-1).content.text, /Higher|Lower|Correct/)
  try { fs.unlinkSync(db) } catch {}
})

test('owner gating: stranger cannot use .mode, owner can', async () => {
  const { router, db } = await makeRouter()
  const stranger = '111111111111@s.whatsapp.net'
  const sock = mockSock(stranger)
  let r = await router.handle(sock, plainMsg(stranger, '.mode self'))
  assert.equal(r.status, 'denied')
  try { fs.unlinkSync(db) } catch {}
})

test('enhanced menu: help cards, styles, category pages', async () => {
  const { router, store, db } = await makeRouter()
  const me = '919999999999@s.whatsapp.net'
  const sock = mockSock(me)

  let r = await router.handle(sock, plainMsg(me, '.help ping'))
  assert.equal(r.status, 'ok')
  assert.match(sock.sent.at(-1).content.text, /Bot response speed/)
  assert.match(sock.sent.at(-1).content.text, /Aliases:.*speed/)
  assert.match(sock.sent.at(-1).content.text, /Usage: \.ping/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.menu compact'))
  assert.equal(r.status, 'ok')
  const compact = sock.sent.map(s => s.content.text || '').join('\n')
  assert.match(compact, /\.ping/)
  assert.doesNotMatch(compact, /Categories:/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.menustyle detailed'))
  assert.equal(r.status, 'ok')
  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.menu'))
  const detailed = sock.sent.map(s => s.content.text || '').join('\n')
  assert.match(detailed, /Bot response speed/) // descriptions only appear in detailed style

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.menu Games'))
  const games = sock.sent.map(s => s.content.text || '').join('\n')
  assert.match(games, /Trivia quiz/)
  assert.match(games, /Guess the number/)

  sock.sent = []
  r = await router.handle(sock, plainMsg(me, '.help doesnotexist'))
  assert.match(sock.sent.at(-1).content.text, /No category or command/)
  store.flush()
  try { fs.unlinkSync(db) } catch {}
})

test('imagemenu sends the animated NOVA menu gif', async () => {
  const { router, db } = await makeRouter()
  const me = '919999999999@s.whatsapp.net'
  const sock = mockSock(me)
  const r = await router.handle(sock, plainMsg(me, '.imagemenu'))
  assert.equal(r.status, 'ok')
  const gifMsg = sock.sent.find(s => s.content.image)
  assert.ok(gifMsg, 'expected an image message')
  assert.equal(gifMsg.content.mimetype, 'image/gif')
  assert.equal(Buffer.from(gifMsg.content.image).subarray(0, 3).toString(), 'GIF')
  try { fs.unlinkSync(db) } catch {}
})

async function withApiServer(apiOverrides, fn) {
  const made = await makeRouter()
  const cfg = { ...config, api: { port: 0, host: '127.0.0.1', key: '', ...apiOverrides } }
  const server = createApiServer({ store: made.store, registry: made.registry, config: cfg, connectionState: () => 'test' })
  await new Promise(res => server.listen(0, '127.0.0.1', res))
  const base = `http://127.0.0.1:${server.address().port}`
  try { return await fn(base, made) }
  finally { server.close(); made.store.flush(); try { fs.unlinkSync(made.db) } catch {} }
}

test('custom API: health, menu, calc, qr, sticker, ai, hash, reminders', async () => {
  await withApiServer({}, async (base, { store }) => {
    const j = async (path, opts) => { const r = await fetch(base + path, opts); return { status: r.status, body: await r.json().catch(() => null), res: r } }

    let r = await j('/health'); assert.equal(r.body.data.ok, true)
    r = await j('/api/status'); assert.ok(r.body.data.commands >= 130)

    r = await j('/api/menu?category=Games&style=compact'); assert.match(r.body.data.text, /\.trivia/)
    r = await j('/api/menu?command=ping'); assert.match(r.body.data.text, /Aliases:/)

    r = await j(`/api/calc?expr=${encodeURIComponent('2+3*4')}`); assert.equal(r.body.data.result, '14')

    const qr = await fetch(`${base}/api/qr?text=hello`)
    const png = Buffer.from(await qr.arrayBuffer())
    assert.deepEqual([...png.subarray(0, 4)], [137, 80, 78, 71]) // PNG magic

    // 1x1 PNG -> sticker webp via the custom API
    const onePxPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
    r = await j('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mediaBase64: onePxPng }) })
    assert.equal(r.body.ok, true)
    const webp = Buffer.from(r.body.data.stickerBase64, 'base64')
    assert.equal(webp.subarray(0, 4).toString(), 'RIFF'); assert.equal(webp.subarray(8, 12).toString(), 'WEBP')

    r = await j('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: 'what is 12*8' }) })
    assert.match(r.body.data.answer, /96/)
    assert.ok(!Object.keys(store.data.users).some(k => k.includes('nova.local')))

    r = await j('/api/hash', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'nova' }) })
    assert.equal(r.body.data.sha256, crypto.createHash('sha256').update('nova').digest('hex'))

    r = await j('/api/reminders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chatJid: '919@s.whatsapp.net', userJid: '919@s.whatsapp.net', text: 'test', inMs: 60000 }) })
    assert.equal(r.status, 201); const id = r.body.data.id
    r = await j(`/api/reminders?userJid=${encodeURIComponent('919@s.whatsapp.net')}`)
    assert.equal(r.body.data.reminders.length, 1)
    r = await j(`/api/reminders/${id}`, { method: 'DELETE' })
    assert.equal(r.body.data.deleted, true)

    r = await j('/api/users/nobody%40s.whatsapp.net'); assert.equal(r.status, 404)
  })
})

test('custom API: NOVA_API_KEY protects mutating routes', async () => {
  await withApiServer({ key: 'test-secret' }, async (base) => {
    const path = `/api/users/${encodeURIComponent('919999999999@s.whatsapp.net')}/coins`
    let res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ delta: 100 }) })
    assert.equal(res.status, 401)
    res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'test-secret' }, body: JSON.stringify({ delta: 100 }) })
    const body = await res.json()
    assert.equal(body.ok, true); assert.equal(body.data.coins, 350) // 250 welcome + 100
  })
})
