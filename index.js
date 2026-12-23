// NOVA MD — entrypoint.
//   node index.js              connect to WhatsApp with a pairing code (default; --qr for QR scan)
//   node index.js --dry-run    load everything, print the menu + self-check, exit
//   node index.js --menu       print the generated menu, exit
//   node index.js --simulate ".ai hello"   test a command with a mock socket (temp DB)
import fs from 'fs'
import os from 'os'
import path from 'path'
import readline from 'readline'
import { config } from './config.js'
import { Store } from './src/core/store.js'
import { loadPlugins, Registry, Router } from './src/core/router.js'
import { buildMenu } from './src/plugins/core.js'
import { tickScheduler } from './src/core/systems.js'
import { sweepSessions } from './src/lib/games.js'
import { startDashboard } from './src/core/dashboard.js'
import { startApiServer } from './src/api/server.js'
import { digitsOf, mention } from './src/core/utils.js'

const argv = process.argv.slice(2)
const has = (f) => argv.includes(f)
const pluginsDir = path.join(config.root, 'src', 'plugins')
const bootAt = Date.now()

async function makeBot(dbFile) {
  const store = new Store(dbFile)
  const registry = await loadPlugins(pluginsDir, new Registry())
  const router = new Router({ store, config, registry, startedAt: bootAt })
  return { store, registry, router }
}

class MockSock {
  constructor(ownerJid) { this.sent = []; this.user = { id: ownerJid }; this.n = 0 }
  async sendMessage(jid, content) {
    this.sent.push({ jid, content })
    return { key: { remoteJid: jid, id: `SIM${++this.n}` } }
  }
  async groupParticipantsUpdate() { return [] }
  async groupSettingUpdate() {}
  async groupInviteCode() { return 'SIMCODE123' }
  async groupRevokeInvite() { return 'NEWSIMCODE' }
  async groupUpdateSubject() {}
  async groupUpdateDescription() {}
  async updateMediaMessage(m) { return m }
}

async function simulate(text) {
  const tmpDb = path.join(os.tmpdir(), `nova-sim-${process.pid}.json`)
  const { router } = await makeBot(tmpDb)
  const ownerDigits = config.owners[0] || '919999999999'
  const sender = `${ownerDigits}@s.whatsapp.net`
  const sock = new MockSock(sender)
  const msg = { key: { remoteJid: sender, fromMe: false, id: 'SIM1' }, pushName: 'Tester', message: { conversation: text } }
  const t0 = Date.now()
  const res = await router.handle(sock, msg)
  console.log(`> ${text}\n[status=${res.status} cmd=${res.cmd || '-'} ${res.ms ?? Date.now() - t0}ms]`)
  for (const s of sock.sent) console.log('--- bot ---', '\n', s.content.text || JSON.stringify(s.content).slice(0, 500))
  try { fs.unlinkSync(tmpDb) } catch {}
  return res
}

async function main() {
  if (has('--simulate')) {
    const i = argv.indexOf('--simulate')
    const text = argv.slice(i + 1).join(' ') || '.menu'
    await simulate(text)
    return
  }
  if (has('--dry-run') || has('--menu')) {
    const tmpDb = path.join(os.tmpdir(), `nova-dry-${process.pid}.json`)
    const { store, registry } = await makeBot(tmpDb)
    console.log(`⚡ ${config.botName} v${config.version} — dry run`)
    console.log(`Plugins: ${registry.plugins.length} (${registry.plugins.map(p => p.name).join(', ')})`)
    console.log(`Commands (incl. aliases): ${registry.commands.size} • Unique: ${registry.list().length}`)
    console.log('Categories:', [...registry.byTag().keys()].join(', '))
    const fakeCtx = { store, config, registry }
    console.log('\n--- generated menu (first 1800 chars) ---')
    console.log(buildMenu(fakeCtx).slice(0, 1800))
    console.log('\n--- simulate: .ping ---'); await simulate('.ping')
    console.log('\n--- simulate: .ai hello ---'); await simulate('.ai hello')
    console.log('\n--- simulate: .bal ---'); await simulate('.bal')
    try { fs.unlinkSync(tmpDb) } catch {}
    return
  }

  const { store, registry, router } = await makeBot(config.dbFile)
  let connectionState = 'connecting'

  // Panel/fresh-deploy safety: make sure runtime folders exist.
  fs.mkdirSync(config.sessionDir, { recursive: true })
  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true })
  if ((config.dashboard.host === '0.0.0.0' || config.api.host === '0.0.0.0') && !config.api.key) {
    console.log('[panel] Dashboard/API are bound to 0.0.0.0 (PORT mode) — set NOVA_API_KEY in env to protect API writes.')
  }

  if (config.api.enabled) startApiServer({ store, registry, config, connectionState: () => connectionState })

  if (has('--api-only')) {
    connectionState = 'api-only'
    if (config.dashboard.enabled) startDashboard({ store, registry, config, connectionState: () => connectionState })
    console.log(`⚡ ${config.botName} custom API+E dashboard running without WhatsApp (Ctrl+C to stop)`)
    const shutdown = () => { console.log('\n[shutdown] flushing DB…'); store.flush(); process.exit(0) }
    process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown)
    return
  }
  const metaCache = new Map()
  // Pairing code by default — QR only when explicitly requested (--qr or PAIR_MODE=qr).
  const qrMode = has('--qr') || config.pairMode === 'qr'
  const preferPair = !qrMode && (config.pairMode === 'code' || has('--pair') || !!config.pairNumber)
  let pairTargetNumber = config.pairNumber
  const alreadyRegistered = () => { try { return JSON.parse(fs.readFileSync(path.join(config.sessionDir, 'creds.json'), 'utf8')).registered === true } catch { return false } }

  const B = await import('@whiskeysockets/baileys').catch(e => { throw new Error(`Baileys not installed — run: npm install (${e.message})`) })
  const makeWASocket = B.default
  const { useMultiFileAuthState, DisconnectReason, makeCacheableSignalKeyStore } = B
  const pino = (await import('pino')).default
  const logger = pino({ level: 'silent' })
  let qrMod = null
  try { qrMod = (await import('qrcode-terminal')).default } catch {}

  const rl = preferPair ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null
  let pendingAnswer = null
  rl?.on('close', () => { pendingAnswer?.(''); pendingAnswer = null })
  const question = (q) => new Promise(r => {
    if (!rl || rl.closed) return r('')
    pendingAnswer = r
    rl.question(q, (a) => { pendingAnswer = null; r(a) })
  })
  let pairingAsked = false
  let reconnectTimer = null

  async function connect() {
    const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir)
    const sock = makeWASocket({
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      logger,
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
    })

    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        connectionState = 'pairing'
        if (!preferPair) {
          // QR mode only when explicitly requested (--qr / PAIR_MODE=qr)
          if (qrMod?.generate) qrMod.generate(qr, { small: true })
          console.log('[whatsapp] Scan the QR above with WhatsApp → Settings → Linked devices → Link a device.')
        } else if (!sock.authState.creds.registered && !pairingAsked) {
          pairingAsked = true
          console.log('[whatsapp] Pairing-code mode — no QR needed.')
          try {
            const number = String(pairTargetNumber || '').replace(/\D/g, '')
            if (number.length < 7) {
              console.log('[whatsapp] No valid pairing number. Set PAIR_NUMBER=919999999999 (country code + number) in .env and restart.')
            } else {
              const code = await sock.requestPairingCode(number)
              const pretty = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
              console.log(`\n[whatsapp] Pairing code: ${pretty}`)
              console.log('[whatsapp] In WhatsApp: Settings → Linked devices → Link with phone number → enter this code.')
              console.log('[whatsapp] It expires soon — restart the bot for a new code if needed.\n')
            }
          } catch (e) { console.error('[whatsapp] pairing code failed:', e.message) }
        }
      }
      if (connection === 'open') {
        connectionState = 'open'; pairingAsked = false
        console.log(`[whatsapp] Connected as ${sock.user?.id || '(linked)'}`)
        rl?.close()
      }
      if (connection === 'close') {
        connectionState = 'closed'
        const code = lastDisconnect?.error?.output?.statusCode
        if (code === DisconnectReason.loggedOut) {
          console.log('[whatsapp] Logged out. Delete the session/ folder and restart to re-link.')
          return
        }
        if (code === DisconnectReason.connectionReplaced) { console.log('[whatsapp] Replaced by another session — not reconnecting.'); return }
        const delay = code === DisconnectReason.restartRequired ? 0 : 3000
        console.log(`[whatsapp] Disconnected (${code || 'unknown'}), reconnecting in ${delay}ms…`)
        if (reconnectTimer) clearTimeout(reconnectTimer)
        reconnectTimer = setTimeout(connect, delay)
      }
    })

    sock.ev.on('messages.upsert', async (event) => {
      if (event.type !== 'notify') return
      for (const msg of event.messages) {
        if (!msg.key?.remoteJid || msg.key.remoteJid === 'status@broadcast') continue
        let groupMeta = null
        if (msg.key.remoteJid.endsWith('@g.us')) {
          const hit = metaCache.get(msg.key.remoteJid)
          if (hit && hit.at > Date.now() - 60000) groupMeta = hit.meta
          else {
            try { groupMeta = await sock.groupMetadata(msg.key.remoteJid); metaCache.set(msg.key.remoteJid, { meta: groupMeta, at: Date.now() }) }
            catch { groupMeta = hit?.meta || null }
          }
        }
        try { await router.handle(sock, msg, { groupMeta }) }
        catch (e) { console.error('[router] unhandled:', e) }
      }
    })

    sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
      metaCache.delete(id)
      const g = store.ensureGroup(id)
      for (const p of participants) {
        const jid = p.id || p.jid || p
        if (typeof jid !== 'string') continue
        if (action === 'add' && g.settings.welcome) {
          await sock.sendMessage(id, { text: `👋 Welcome ${mention(jid)} to the group!\nI'm ${store.data.settings.botName || config.botName} ⚡ — type ${store.data.settings.prefix || config.prefixes[0]}menu to see everything I can do.`, mentions: [jid] }).catch(() => {})
        } else if (action === 'remove' && g.settings.goodbye) {
          await sock.sendMessage(id, { text: `👋 Goodbye ${mention(jid)}! We'll keep your seat warm.`, mentions: [jid] }).catch(() => {})
        }
      }
      store.save()
    })
    sock.ev.on('groups.update', (updates) => { for (const u of updates || []) if (u.id) metaCache.delete(u.id) })

    globalThis.__novaSock = sock
    if (!globalThis.__novaScheduler) {
      globalThis.__novaScheduler = setInterval(async () => {
        const s = globalThis.__novaSock; if (!s) return
        await tickScheduler(store, s, config); await sweepSessions(s)
      }, 7000)
    }
    return sock
  }

  if (config.dashboard.enabled) {
    startDashboard({ store, registry, config, connectionState: () => connectionState })
  }
  console.log(`⚡ ${config.botName} v${config.version} starting… plugins=${registry.plugins.length} commands=${registry.list().length} pairing=${preferPair ? 'code' : 'qr'}`)

  // Ask for the pairing number right at startup (skipped if already linked or PAIR_NUMBER is set).
  if (preferPair && !pairTargetNumber && !alreadyRegistered()) {
    const answer = await question('📱 Enter your WhatsApp number for the pairing code (digits only, with country code): ')
    const entered = String(answer || '').replace(/\D/g, '')
    if (entered.length >= 7) {
      pairTargetNumber = entered
      console.log(`[whatsapp] Pairing code will be requested for +${entered}`)
    } else if (entered) {
      console.log('[whatsapp] That number looks too short — set PAIR_NUMBER in .env and restart.')
    } else {
      console.log('[whatsapp] No number entered — set PAIR_NUMBER in .env and restart, or run in a terminal to type it at startup.')
    }
  }

  await connect()

  const shutdown = () => { console.log('\n[shutdown] flushing DB…'); store.flush(); process.exit(0) }
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown)
}

main().catch(e => { console.error(e); process.exit(1) })
