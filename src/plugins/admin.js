// Group admin + shields: kick/promote/tag, warn system, mutes, link/welcome toggles.
import { mention, parseDuration, fmtDuration, truncate } from '../core/utils.js'

export default {
  name: 'admin', tags: ['Admin'],
  commands: {
    kick: { aliases: ['remove'], desc: 'Kick a user: .kick @user', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .kick @user (or reply to them)')
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], 'remove')
      await ctx.reply(`👢 ${mention(t)} removed.`)
    } },
    promote: { desc: 'Promote to admin: .promote @user', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .promote @user')
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], 'promote'); await ctx.reply(`⬆️ ${mention(t)} is now an admin.`)
    } },
    demote: { desc: 'Demote an admin: .demote @user', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .demote @user')
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], 'demote'); await ctx.reply(`⬇️ ${mention(t)} demoted.`)
    } },
    add: { desc: 'Add a number to the group: .add 919999999999', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      const d = (ctx.text || '').replace(/\D/g, '')
      if (d.length < 7) return ctx.reply('Usage: .add <country-code number>')
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [`${d}@s.whatsapp.net`], 'add')
      await ctx.reply(`➕ ${d} added (if their privacy allows it).`)
    } },
    tagall: { aliases: ['everyone'], desc: 'Mention everyone: .tagall [message]', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const ids = ctx.participants.map(p => p.id || p.jid).filter(Boolean)
      const list = ids.map((id, i) => `${i + 1}. ${mention(id)}`).join('\n')
      await ctx.send({ text: `📢 *Tag-all*${ctx.text ? '\n' + truncate(ctx.text, 500) : ''}\n\n${list}`, mentions: ids })
    } },
    hidetag: { desc: 'Send a hidden-tag message (mentions everyone silently)', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const ids = ctx.participants.map(p => p.id || p.jid).filter(Boolean)
      const text = ctx.text || (ctx.quoted ? '' : '')
      if (!text) return ctx.reply('Usage: .hidetag <message> (or reply to a message with .hidetag)')
      await ctx.send({ text, mentions: ids }, { quoted: false })
    } },
    open: { desc: 'Open the group for everyone', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => { await ctx.sock.groupSettingUpdate(ctx.chat, 'not_announcement'); await ctx.reply('🔓 Group opened.') } },
    close: { desc: 'Close the group (admins only can message)', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => { await ctx.sock.groupSettingUpdate(ctx.chat, 'announcement'); await ctx.reply('🔒 Group closed — only admins can send messages.') } },
    link: { aliases: ['gclink'], desc: 'Group invite link', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      const code = await ctx.sock.groupInviteCode(ctx.chat)
      await ctx.reply(`🔗 https://chat.whatsapp.com/${code}`)
    } },
    revoke: { aliases: ['revokelink', 'gctime'], desc: 'Reset the group invite link', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      const code = await ctx.sock.groupRevokeInvite(ctx.chat)
      await ctx.reply(`♻️ New link: https://chat.whatsapp.com/${code}`)
    } },
    gname: { desc: 'Rename the group: .gname <new name>', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .gname <new name>')
      await ctx.sock.groupUpdateSubject(ctx.chat, truncate(ctx.text, 100)); await ctx.reply('✅ Group renamed.')
    } },
    gdesc: { desc: 'Set group description: .gdesc <text>', groupOnly: true, adminOnly: true, botAdminOnly: true, handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .gdesc <text>')
      await ctx.sock.groupUpdateDescription(ctx.chat, truncate(ctx.text, 1000)); await ctx.reply('✅ Description set.')
    } },
    warn: { desc: 'Warn a user (3 warns = kick): .warn @user [reason]', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .warn @user')
      const g = ctx.store.ensureGroup(ctx.chat)
      g.warns[t] = (g.warns[t] || 0) + 1; ctx.store.save()
      const n = g.warns[t]
      if (n >= 3) {
        delete g.warns[t]; ctx.store.save()
        if (ctx.isBotAdmin) { await ctx.reply(`🚫 ${mention(t)} reached 3 warnings — removed.`); await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], 'remove').catch(() => {}) }
        else await ctx.reply(`🚫 ${mention(t)} reached 3 warnings. Make me admin to auto-kick.`)
      } else await ctx.reply(`⚠️ ${mention(t)} warned (${n}/3). ${ctx.text ? '\nReason: ' + truncate(ctx.text, 200) : ''}`)
    } },
    warnings: { aliases: ['warns'], desc: 'Check warnings: .warnings @user', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid() || ctx.sender; const g = ctx.store.ensureGroup(ctx.chat)
      await ctx.reply(`⚠️ ${mention(t)} has ${g.warns[t] || 0}/3 warnings.`)
    } },
    clearwarn: { desc: 'Clear a user\'s warnings', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .clearwarn @user')
      delete ctx.store.ensureGroup(ctx.chat).warns[t]; ctx.store.save(); await ctx.reply(`✅ Warnings cleared for ${mention(t)}.`)
    } },
    mute: { desc: 'Bot-mute a user: .mute @user 10m (default 1h)', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .mute @user [duration]')
      const dur = parseDuration(ctx.args.find(a => /^[0-9]/.test(a)) || '', { defaultUnit: 'm' }) || 3600e3
      const g = ctx.store.ensureGroup(ctx.chat); g.muted[t] = Date.now() + dur; ctx.store.save()
      await ctx.reply(`🔇 ${mention(t)} muted for ${fmtDuration(dur)}.`)
    } },
    unmute: { desc: 'Unmute a user', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .unmute @user')
      delete ctx.store.ensureGroup(ctx.chat).muted[t]; ctx.store.save(); await ctx.reply(`🔊 ${mention(t)} unmuted.`)
    } },
    antilink: { desc: 'Link shield: .antilink on|strict|off', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const g = ctx.store.ensureGroup(ctx.chat); const a = (ctx.text || '').toLowerCase()
      g.settings.antilink = a === 'strict' ? 'strict' : a === 'on' ? 'group' : a === 'off' ? false : g.settings.antilink
      ctx.store.save()
      await ctx.reply(g.settings.antilink ? `🛡️ Link shield *${g.settings.antilink}* ON — group invite links get deleted, repeat offenders kicked.` : '🛡️ Link shield OFF.')
    } },
    welcome: { desc: 'Welcome messages: .welcome on|off', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const g = ctx.store.ensureGroup(ctx.chat); const a = (ctx.text || '').toLowerCase()
      g.settings.welcome = a === 'off' ? false : a === 'on' ? true : !g.settings.welcome; ctx.store.save()
      await ctx.reply(`👋 Welcome messages ${g.settings.welcome ? '*ON*' : '*OFF*'}.`)
    } },
    goodbye: { desc: 'Goodbye messages: .goodbye on|off', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const g = ctx.store.ensureGroup(ctx.chat); const a = (ctx.text || '').toLowerCase()
      g.settings.goodbye = a === 'off' ? false : a === 'on' ? true : !g.settings.goodbye; ctx.store.save()
      await ctx.reply(`👋 Goodbye messages ${g.settings.goodbye ? '*ON*' : '*OFF*'}.`)
    } },
    gban: { desc: 'Group-ban a user from using the bot here: .gban @user', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .gban @user')
      ctx.store.ensureGroup(ctx.chat).banned[t] = true; ctx.store.save(); await ctx.reply(`🚫 ${mention(t)} banned from bot commands in this group.`)
    } },
    ungban: { desc: 'Remove a group ban', groupOnly: true, adminOnly: true, handler: async (ctx) => {
      const t = ctx.targetJid(); if (!t) return ctx.reply('Usage: .ungban @user')
      delete ctx.store.ensureGroup(ctx.chat).banned[t]; ctx.store.save(); await ctx.reply(`✅ ${mention(t)} unbanned here.`)
    } },
    groupsettings: { aliases: ['gsettings'], desc: 'Show this group\'s NOVA settings', groupOnly: true, handler: async (ctx) => {
      const g = ctx.store.ensureGroup(ctx.chat); const s = g.settings
      await ctx.reply(`⚙️ *Group settings*\n🛡️ Antilink: ${s.antilink || 'off'}\n👋 Welcome: ${s.welcome ? 'on' : 'off'}\n👋 Goodbye: ${s.goodbye ? 'on' : 'off'}\n🔇 Muted users: ${Object.keys(g.muted).filter(k => g.muted[k] > Date.now()).length}`)
    } },
  },
}
