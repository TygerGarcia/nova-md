// VaultDB — tiny persistent JSON store with atomic writes.
// One file, debounced saves, tmp+rename swap, corrupt-file backup. No native deps.
import fs from 'fs'
import path from 'path'

const defaults = () => ({
  users: {},        // jid -> profile/economy record
  groups: {},       // jid -> { settings, warns, muted, banned }
  chats: {},        // every chat the bot has seen (for broadcast)
  settings: { mode: 'public', prefix: null, botName: null },
  banned: {},       // global bans: jid -> reason
  premium: {},      // jid -> expiry ts (0 = lifetime). Mirrored onto user records too.
  scheduled: [],    // reminders / repeats: {id, chatJid, userJid, text, runAt, repeatMs}
  reports: [],
  stats: { commands: 0, perCommand: {}, startedAt: Date.now() },
})

export const xpForLevel = (level) => Math.floor(100 * Math.pow(level, 1.5))
// Level math: reaching level N+1 requires cumulative xp >= xpForLevel(N).
export function levelInfo(xp = 0) {
  let level = 1
  while (xp >= xpForLevel(level)) level++
  const base = level <= 1 ? 0 : xpForLevel(level - 1)
  const next = xpForLevel(level)
  return { level, base, next, into: xp - base, span: Math.max(1, next - base), progress: Math.min(1, Math.max(0, (xp - base) / Math.max(1, next - base))) }
}

export class Store {
  constructor(file) {
    this.file = file
    this.data = defaults()
    this._timer = null
    this.load()
  }
  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      const parsed = JSON.parse(raw)
      this.data = { ...defaults(), ...parsed, stats: { ...defaults().stats, ...(parsed.stats || {}) } }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        try { fs.copyFileSync(this.file, `${this.file}.bak-${Date.now()}`) } catch {}
        console.error('[store] db unreadable, backed up and starting fresh:', e.message)
      }
    }
  }
  saveNow() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.data))
      fs.renameSync(tmp, this.file)
    } catch (e) { console.error('[store] save failed:', e.message) }
  }
  save() {
    if (this._timer) return
    this._timer = setTimeout(() => { this._timer = null; this.saveNow() }, 250)
    this._timer.unref?.()
  }
  flush() { if (this._timer) { clearTimeout(this._timer); this._timer = null } this.saveNow() }

  ensureUser(jid, pushName = '') {
    let u = this.data.users[jid]
    if (!u) {
      u = this.data.users[jid] = {
        jid, name: pushName || '', coins: 250, xp: 0, level: 1,
        inventory: [], shieldUntil: 0, luckyUntil: 0,
        lastDaily: '', dailyStreak: 0, lastWork: 0, lastCrime: 0, lastRob: 0,
        premiumUntil: this.data.premium[jid] || 0,
        aiChat: false, aiHistory: [], cmdCount: 0, createdAt: Date.now(), lastSeen: Date.now(),
      }
    }
    if (pushName && !u.name) u.name = pushName
    u.lastSeen = Date.now()
    if (this.data.premium[jid] && !u.premiumUntil) u.premiumUntil = this.data.premium[jid]
    return u
  }
  ensureGroup(jid) {
    let g = this.data.groups[jid]
    if (!g) {
      g = this.data.groups[jid] = {
        settings: { antilink: false, welcome: true, goodbye: true }, // antilink: false|'group'|'strict'
        warns: {}, muted: {}, banned: {}, welcomeText: null, goodbyeText: null,
      }
    }
    if (!g.settings) g.settings = { antilink: false, welcome: true, goodbye: true }
    return g
  }
  trackChat(jid, isGroup) {
    if (!jid || jid === 'status@broadcast') return
    if (!this.data.chats[jid]) this.data.chats[jid] = { isGroup: !!isGroup, lastSeen: Date.now() }
    else this.data.chats[jid].lastSeen = Date.now()
  }
  addXp(user, amount) {
    const before = levelInfo(user.xp).level
    user.xp += Math.max(0, Math.floor(amount))
    const after = levelInfo(user.xp)
    user.level = after.level
    return { leveled: after.level > before, ...after }
  }
  isPremium(jidOrUser) {
    const jid = typeof jidOrUser === 'string' ? jidOrUser : jidOrUser?.jid
    const exp = this.data.premium[jid] || (typeof jidOrUser === 'object' ? jidOrUser?.premiumUntil : 0) || 0
    return exp === -1 || exp > Date.now()
  }
  setPremium(jid, expiryTs) {
    // expiryTs: >0 = expires at ts, -1 = lifetime, 0 = remove
    if (expiryTs) this.data.premium[jid] = expiryTs; else delete this.data.premium[jid]
    const u = this.data.users[jid]; if (u) u.premiumUntil = expiryTs
    this.save()
  }
  addSchedule(item) {
    const id = `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`
    this.data.scheduled.push({ id, runAt: Date.now(), repeatMs: 0, ...item })
    this.save(); return id
  }
  removeSchedule(id) {
    const before = this.data.scheduled.length
    this.data.scheduled = this.data.scheduled.filter(s => s.id !== id)
    this.save(); return this.data.scheduled.length < before
  }
}
export default Store
