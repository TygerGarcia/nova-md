// Reminders — one-shot and repeating, persisted in VaultDB, fired by the scheduler tick.
import { parseDuration, fmtDuration, truncate } from '../core/utils.js'

export default {
  name: 'reminder', tags: ['Reminder'],
  commands: {
    remind: { aliases: ['remindme', 'timer', 'setreminder'], desc: 'Set a reminder: .remind 10m water the plants (or .remind 1h30m ...)', handler: async (ctx) => {
      const m = ctx.text.match(/^(\S+)\s+([\s\S]+)$/)
      if (!m) return ctx.reply('Usage: .remind <time> <text>\nExamples: .remind 10m stretch • .remind 2h meeting • .remind 1d pay rent')
      const ms = parseDuration(m[1], { defaultUnit: 'm' })
      if (!ms) return ctx.reply('⏱ Use a time like 10s, 5m, 1h30m, 2d.')
      const id = ctx.store.addSchedule({ chatJid: ctx.chat, userJid: ctx.sender, text: truncate(m[2], 300), runAt: Date.now() + ms, repeatMs: 0 })
      await ctx.reply(`⏰ Reminder *${id}* set for ${fmtDuration(ms)} from now.`)
    } },
    every: { desc: 'Repeating reminder: .every 1h drink water', handler: async (ctx) => {
      const m = ctx.text.match(/^(\S+)\s+([\s\S]+)$/)
      if (!m) return ctx.reply('Usage: .every <interval> <text>  (min 1m)')
      const ms = parseDuration(m[1], { defaultUnit: 'm', maxMs: 7 * 86400e3 })
      if (!ms || ms < 60000) return ctx.reply('⏱ Interval must be at least 1 minute (e.g. 1h).')
      const id = ctx.store.addSchedule({ chatJid: ctx.chat, userJid: ctx.sender, text: truncate(m[2], 300), runAt: Date.now() + ms, repeatMs: ms })
      await ctx.reply(`🔁 Repeating reminder *${id}* every ${fmtDuration(ms)}. Cancel with .cancelremind ${id}`)
    } },
    reminders: { aliases: ['mytimers'], desc: 'List your reminders', handler: async (ctx) => {
      const mine = ctx.store.data.scheduled.filter(s => s.userJid === ctx.sender)
      if (!mine.length) return ctx.reply('📭 No reminders. Set one: .remind 10m ...')
      await ctx.reply('⏰ *Your reminders*\n' + mine.map(s => `• *${s.id}* ${s.repeatMs ? 'every ' + fmtDuration(s.repeatMs) : 'in ' + fmtDuration(s.runAt - Date.now())} — ${truncate(s.text, 80)}`).join('\n'))
    } },
    cancelremind: { aliases: ['delremind'], desc: 'Cancel a reminder by id', handler: async (ctx) => {
      const ok = ctx.store.removeSchedule((ctx.text || '').trim())
      await ctx.reply(ok ? '✅ Reminder cancelled.' : '❌ No reminder with that id.')
    } },
  },
}
