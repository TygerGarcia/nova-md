// Cross-cutting systems that run before/around every command:
// flood shield, link shield, group mute list, per-group warnings, scheduler tick, XP drip.
import { digitsOf, fmtDuration } from './utils.js'

const flood = new Map()       // key -> timestamps[]
const floodMuted = new Map()  // key -> until ts
const xpSeen = new Map()      // jid -> last xp award ts

export function checkFlood(ctx, { limit, windowSec, muteSec }) {
  if (ctx.isOwner || ctx.isAdmin) return false
  const key = `${ctx.chat}|${ctx.sender}`
  const now = Date.now()
  if ((floodMuted.get(key) || 0) > now) return true
  const arr = (flood.get(key) || []).filter(t => now - t < windowSec * 1000)
  arr.push(now)
  if (arr.length > limit) { floodMuted.set(key, now + muteSec * 1000); flood.delete(key); return true }
  flood.set(key, arr)
  return false
}

const LINK_PATTERNS = {
  group: [/chat\.whatsapp\.com\/[a-zA-Z0-9_-]+/i],
  strict: [/chat\.whatsapp\.com\/[a-zA-Z0-9_-]+/i, /wa\.me\//i, /t\.me\//i, /https?:\/\/(?!chat\.whatsapp\.com)[^\s]+/i],
}

export async function antiLink(ctx) {
  if (!ctx.isGroup || ctx.isAdmin || ctx.isOwner) return false
  const g = ctx.store.ensureGroup(ctx.chat)
  const mode = g.settings.antilink
  if (!mode) return false
  const pats = LINK_PATTERNS[mode === 'strict' ? 'strict' : 'group']
  if (!pats.some(re => re.test(ctx.body || ''))) return false

  g.warns[ctx.sender] = (g.warns[ctx.sender] || 0) + 1
  const warns = g.warns[ctx.sender]
  ctx.store.save()
  if (ctx.isBotAdmin) { try { await ctx.deleteMsg() } catch {} }
  if (warns >= 3) {
    delete g.warns[ctx.sender]
    ctx.store.save()
    if (ctx.isBotAdmin) {
      try {
        await ctx.reply(`🚫 ${ctx.mentionText(ctx.sender)} posted links after 3 warnings — removed from the group.`)
        await ctx.sock.groupParticipantsUpdate(ctx.chat, [ctx.sender], 'remove')
      } catch { await ctx.reply(`⚠️ ${ctx.mentionText(ctx.sender)} hit 3 link warnings. Make me admin to auto-remove link spammers.`) }
    } else {
      await ctx.reply(`⚠️ ${ctx.mentionText(ctx.sender)} hit 3 link warnings (make me admin to auto-remove).`)
    }
  } else {
    await ctx.reply(`⚠️ ${ctx.mentionText(ctx.sender)} links are not allowed here. Warning ${warns}/3.`)
  }
  return true
}

export function isMuted(ctx) {
  if (!ctx.isGroup || ctx.isOwner || ctx.isAdmin) return false
  const until = ctx.store.ensureGroup(ctx.chat).muted[ctx.sender] || 0
  return until > Date.now()
}

export function awardActivityXp(ctx, amount = 1, throttleMs = 60000) {
  const now = Date.now()
  if (now - (xpSeen.get(ctx.sender) || 0) < throttleMs) return null
  xpSeen.set(ctx.sender, now)
  const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
  return ctx.store.addXp(u, amount)
}

// Fire due reminders/repeats. Called on an interval by index.js.
export async function tickScheduler(store, sock, config) {
  const now = Date.now()
  const due = store.data.scheduled.filter(s => s.runAt <= now)
  for (const s of due) {
    try {
      await sock.sendMessage(s.chatJid, { text: `⏰ *Reminder*\n${s.text}\n— for @${digitsOf(s.userJid)}` , mentions: [s.userJid] })
    } catch (e) { console.error('[scheduler]', e.message) }
    if (s.repeatMs > 0) s.runAt = now + s.repeatMs
    else store.data.scheduled = store.data.scheduled.filter(x => x.id !== s.id)
  }
  if (due.length) store.save()
  return due.length
}

export { fmtDuration }
