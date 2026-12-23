// NovaCore router: plugin registry + command dispatch.
// Plugin format (each file in src/plugins/ default-exports one object):
//   export default {
//     name: 'economy', tags: ['Economy'],
//     commands: { daily: { aliases: [], desc: '', cooldown: 0, handler: async (ctx, args) => {} } },
//     onMessage: async (ctx) => {}   // optional: game answers, AI-chat mode…
//   }
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { buildCtx } from './context.js'
import { isOwnerJid } from '../../config.js'
import { parseDuration, truncate } from './utils.js'
import { antiLink, checkFlood, isMuted, awardActivityXp } from './systems.js'

export class Registry {
  constructor() { this.commands = new Map(); this.plugins = []; this.hooks = [] }
  register(plugin) {
    if (!plugin?.commands) return
    const entry = { name: plugin.name || 'plugin', tags: plugin.tags || ['Misc'], file: plugin.file || '' }
    this.plugins.push(entry)
    for (const [rawName, def] of Object.entries(plugin.commands)) {
      if (typeof def?.handler !== 'function') continue
      const names = [rawName, ...(def.aliases || [])].map(s => String(s).toLowerCase())
      const cmd = { name: names[0], aliases: names.slice(1), plugin: entry.name, tags: entry.tags, ...def }
      for (const n of names) this.commands.set(n, cmd)
    }
    if (typeof plugin.onMessage === 'function') this.hooks.push({ plugin: entry.name, fn: plugin.onMessage })
  }
  get(name) { return this.commands.get(String(name).toLowerCase()) }
  list() {
    const seen = new Map()
    for (const c of this.commands.values()) seen.set(c.name, c)
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
  }
  byTag() {
    const map = new Map()
    for (const c of this.list()) for (const t of (c.tags || ['Misc'])) {
      if (!map.has(t)) map.set(t, [])
      map.get(t).push(c)
    }
    return map
  }
}

export async function loadPlugins(dir, registry = new Registry()) {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort()
  for (const f of files) {
    try {
      const mod = await import(pathToFileURL(path.join(dir, f)).href + `?v=${Date.now()}`)
      const plugin = mod.default || mod.plugin
      if (plugin) registry.register({ ...plugin, file: f })
    } catch (e) {
      console.error(`[plugins] failed to load ${f}:`, e.message)
    }
  }
  return registry
}

const cooldowns = new Map() // `${cmd}|${sender}` -> ts

export function parseCommand(body, prefixes) {
  const text = String(body || '').trim()
  if (!text) return null
  const prefix = [...prefixes].sort((a, b) => b.length - a.length).find(p => text.startsWith(p))
  if (!prefix) return null
  const rest = text.slice(prefix.length).trim()
  if (!rest) return null
  const [rawCmd, ...args] = rest.split(/\s+/)
  return { prefix, cmd: rawCmd.toLowerCase(), args, text: args.join(' ') }
}

export class Router {
  constructor({ store, config, registry, startedAt }) {
    this.store = store; this.config = config; this.registry = registry; this.startedAt = startedAt
  }
  prefixes() {
    const s = this.store.data.settings
    const p = s.prefix || this.config.prefixes[0] || '.'
    // Custom prefix replaces the first slot; the rest stays available.
    return [p, ...this.config.prefixes.filter(x => x !== p)]
  }
  async handle(sock, msg, { groupMeta = null } = {}) {
    if (!msg?.key?.remoteJid || msg.key.remoteJid === 'status@broadcast') return { status: 'ignored' }
    const ctx = buildCtx({ sock, msg, store: this.store, config: this.config, groupMeta, registry: this.registry, startedAt: this.startedAt })
    ctx.isOwner = isOwnerJid(ctx.sender)
    const user = this.store.ensureUser(ctx.sender, ctx.pushName)
    ctx.user = user
    this.store.trackChat(ctx.chat, ctx.isGroup)

    // Global ban / self mode — silent for strangers, owner always passes.
    if (!ctx.isOwner && this.store.data.banned[ctx.sender]) return { status: 'banned' }
    if (!ctx.isOwner && this.store.data.settings.mode === 'self') return { status: 'self-mode' }

    const parsed = parseCommand(ctx.body, this.prefixes())

    // Plugin message hooks run for non-command text (games awaiting an answer,
    // AI-chat mode). If a hook consumes the message we stop there.
    if (!parsed) {
      for (const h of this.registry.hooks) {
        try { if (await h.fn(ctx)) { this.store.save(); return { status: 'hook', plugin: h.plugin } } }
        catch (e) { console.error('[hook]', h.plugin, e.message) }
      }
      awardActivityXp(ctx, 1)
      this.store.save()
      return { status: 'no-command' }
    }

    ctx.args = parsed.args; ctx.text = parsed.text; ctx.cmdName = parsed.cmd
    const cmd = this.registry.get(parsed.cmd)
    if (!cmd) return { status: 'unknown', cmd: parsed.cmd }

    // Shields (not for owner/admins; .menu etc. from a flooded user is dropped silently).
    if (!ctx.isOwner && checkFlood(ctx, this.config.limits)) return { status: 'flood' }
    if (await antiLink(ctx)) return { status: 'antilink' }
    if (isMuted(ctx)) return { status: 'muted' }

    // Permission gates
    const fail = async (t) => { await ctx.reply(t); return { status: 'denied' } }
    if (cmd.ownerOnly && !ctx.isOwner) return fail('👑 This command is for the bot owner only.')
    if (cmd.groupOnly && !ctx.isGroup) return fail('👥 This command only works in groups.')
    if (cmd.privateOnly && ctx.isGroup) return fail('🔒 This command only works in a private chat.')
    if (cmd.adminOnly && (!ctx.isGroup || !ctx.isAdmin) && !ctx.isOwner) return fail('🛡️ Group admins only.')
    if (cmd.botAdminOnly && ctx.isGroup && !ctx.isBotAdmin && !ctx.isOwner) return fail('🤖 I need to be a group admin for that.')
    if (cmd.premiumOnly && !ctx.isOwner && !this.store.isPremium(ctx.sender)) return fail('💎 Premium command. Ask the owner for premium access.')

    // Cooldown
    const cdMs = typeof cmd.cooldown === 'number' ? cmd.cooldown * 1000 : (parseDuration(cmd.cooldown || '') || 0)
    const cdKey = `${cmd.name}|${ctx.sender}`
    if (cdMs > 0 && !ctx.isOwner) {
      const left = cdMs - (Date.now() - (cooldowns.get(cdKey) || 0))
      if (left > 0) return fail(`⏳ Wait ${Math.ceil(left / 1000)}s before using .${cmd.name} again.`)
    }
    // Coin cost (generic; economy plugins usually manage their own wagers)
    if (cmd.cost && !ctx.isOwner) {
      if (user.coins < cmd.cost) return fail(`🪙 You need ${cmd.cost} coins for that (you have ${user.coins}). Earn more with .daily / .work.`)
      user.coins -= cmd.cost
    }
    cooldowns.set(cdKey, Date.now())

    const t0 = Date.now()
    try {
      if (cmd.react) await ctx.react(cmd.react).catch(() => {})
      await cmd.handler(ctx, parsed.args)
      user.cmdCount = (user.cmdCount || 0) + 1
      this.store.data.stats.commands++
      const pc = this.store.data.stats.perCommand
      pc[cmd.name] = (pc[cmd.name] || 0) + 1
      const xp = awardActivityXp(ctx, cmd.xp ?? 5, 0)
      if (xp?.leveled) await ctx.reply(`🎉 Level up! You are now level ${xp.level}.`).catch(() => {})
      this.store.save()
      return { status: 'ok', cmd: cmd.name, ms: Date.now() - t0 }
    } catch (e) {
      const msg = truncate(e?.message || String(e), 1200)
      console.error(`[cmd] .${cmd.name} failed:`, e)
      await ctx.reply(`❌ ${msg}`).catch(() => {})
      this.store.save()
      return { status: 'error', cmd: cmd.name, error: msg }
    }
  }
}
