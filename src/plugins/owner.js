// Owner suite — shielded: eval/exec only run if ENABLE_EVAL / ENABLE_EXEC are set in env.
import { exec } from 'child_process'
import { promisify } from 'util'
import { mention, truncate, sleep, fmtBytes } from '../core/utils.js'
import fs from 'fs'
const execP = promisify(exec)

export default {
  name: 'owner', tags: ['Owner'],
  commands: {
    mode: { ownerOnly: true, desc: 'Bot mode: .mode public | self', handler: async (ctx) => {
      const a = (ctx.text || '').toLowerCase()
      if (a === 'public' || a === 'self') { ctx.store.data.settings.mode = a; ctx.store.save() }
      await ctx.reply(`🤖 Mode is *${ctx.store.data.settings.mode}*.` + (ctx.store.data.settings.mode === 'self' ? '\nOnly you (owner) can use commands now.' : ''))
    } },
    setprefix: { ownerOnly: true, desc: 'Change prefix: .setprefix !  (or .setprefix reset)', handler: async (ctx) => {
      const p = (ctx.text || '').trim()
      if (p === 'reset' || p === '') { ctx.store.data.settings.prefix = null }
      else if (p.length <= 3 && !/\w/.test(p)) ctx.store.data.settings.prefix = p
      else return ctx.reply('Prefix must be 1–3 symbols, e.g. . ! # $')
      ctx.store.save()
      await ctx.reply(`✅ Prefix set to *${ctx.store.data.settings.prefix || ctx.config.prefixes[0]}*`)
    } },
    setname: { ownerOnly: true, desc: 'Rename the bot: .setname <name>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .setname <name>')
      ctx.store.data.settings.botName = truncate(ctx.text, 40); ctx.store.save()
      await ctx.reply(`✅ Bot renamed to *${ctx.store.data.settings.botName}* everywhere.`)
    } },
    ban: { ownerOnly: true, desc: 'Ban a user globally: .ban @user [reason]', handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .ban @user')
      ctx.store.data.banned[t] = truncate(ctx.text || 'banned by owner', 200); ctx.store.save()
      await ctx.reply(`🚫 ${mention(t)} banned globally.`)
    } },
    unban: { ownerOnly: true, desc: 'Unban a user', handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .unban @user')
      delete ctx.store.data.banned[t]; ctx.store.save(); await ctx.reply(`✅ ${mention(t)} unbanned.`)
    } },
    banlist: { ownerOnly: true, desc: 'List global bans', handler: async (ctx) => {
      const b = Object.entries(ctx.store.data.banned)
      await ctx.reply(b.length ? '🚫 *Banned*\n' + b.map(([j, r]) => `• ${mention(j)} — ${truncate(r, 60)}`).join('\n') : '🚫 No bans.')
    } },
    addprem: { ownerOnly: true, aliases: ['setpremium'], desc: 'Give premium: .addprem @user [days]', handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .addprem @user [days]')
      const days = parseInt(ctx.args.find(a => /^\d+$/.test(a)), 10)
      const exp = days ? Date.now() + days * 86400e3 : -1
      ctx.store.setPremium(t, exp)
      await ctx.reply(`💎 ${mention(t)} is now premium${days ? ` for ${days} day(s)` : ' forever'}.`)
    } },
    remprem: { ownerOnly: true, desc: 'Remove premium', handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .remprem @user')
      ctx.store.setPremium(t, 0); await ctx.reply(`💎 Premium removed from ${mention(t)}.`)
    } },
    premiumlist: { ownerOnly: true, aliases: ['premlist'], desc: 'List premium users', handler: async (ctx) => {
      const list = Object.entries(ctx.store.data.premium).filter(([, e]) => e === -1 || e > Date.now())
      await ctx.reply(list.length ? '💎 *Premium*\n' + list.map(([j, e]) => `• ${mention(j)} — ${e === -1 ? 'lifetime' : new Date(e).toLocaleDateString()}`).join('\n') : '💎 Nobody is premium yet.')
    } },
    broadcast: { aliases: ['bc'], ownerOnly: true, desc: 'Broadcast to all known chats: .broadcast <text>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .broadcast <text>')
      const chats = Object.keys(ctx.store.data.chats)
      await ctx.reply(`📢 Broadcasting to ${chats.length} chats…`)
      let ok = 0
      for (const jid of chats) { try { await ctx.sock.sendMessage(jid, { text: `📢 *Broadcast*\n${truncate(ctx.text, 1500)}` }); ok++ } catch {} await sleep(800) }
      await ctx.reply(`✅ Broadcast delivered to ${ok}/${chats.length} chats.`)
    } },
    reports: { ownerOnly: true, desc: 'Read user reports', handler: async (ctx) => {
      const r = ctx.store.data.reports.slice(-15).reverse()
      await ctx.reply(r.length ? '📥 *Latest reports*\n' + r.map(x => `*${x.id}* from ${mention(x.from)}: ${truncate(x.text, 120)}`).join('\n') : '📥 No reports yet.')
    } },
    dbstats: { ownerOnly: true, desc: 'Database statistics', handler: async (ctx) => {
      const f = ctx.store.file; let size = 0; try { size = fs.statSync(f).size } catch {}
      const s = ctx.store.data
      await ctx.reply(`🗄️ *VaultDB*\nUsers: ${Object.keys(s.users).length}\nGroups: ${Object.keys(s.groups).length}\nChats: ${Object.keys(s.chats).length}\nScheduled: ${s.scheduled.length}\nBanned: ${Object.keys(s.banned).length}\nFile: ${fmtBytes(size)}`)
    } },
    restart: { ownerOnly: true, desc: 'Restart the process (use under pm2/nodemon/systemd)', handler: async (ctx) => {
      ctx.store.flush()
      await ctx.reply('♻️ Restarting… (if you run plain `node index.js`, restart it manually)')
      setTimeout(() => process.exit(0), 1500)
    } },
    eval: { ownerOnly: true, desc: 'Evaluate JS (needs ENABLE_EVAL=1)', handler: async (ctx) => {
      if (!ctx.config.security.enableEval) return ctx.reply('🔒 Eval is disabled. Set ENABLE_EVAL=1 in .env only if you fully trust every owner.')
      try { const out = await eval(`(async()=>{ ${ctx.text} })()`); await ctx.reply(truncate(String(out ?? out), 3000)) }
      catch (e) { await ctx.reply('❌ ' + truncate(e.message, 1000)) }
    } },
    exec: { ownerOnly: true, aliases: ['shell', 'cmd'], desc: 'Run a shell command (needs ENABLE_EXEC=1)', handler: async (ctx) => {
      if (!ctx.config.security.enableExec) return ctx.reply('🔒 Shell is disabled. Set ENABLE_EXEC=1 in .env only on a server you control.')
      if (!ctx.text) return ctx.reply('Usage: .exec <command>')
      try {
        const { stdout, stderr } = await execP(ctx.text, { timeout: 30000, cwd: ctx.config.root })
        await ctx.reply(truncate(stdout + stderr || '(no output)', 3000))
      } catch (e) { await ctx.reply('❌ ' + truncate((e.stdout || '') + (e.stderr || e.message), 3000)) }
    } },
  },
}
