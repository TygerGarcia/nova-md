// Core plugin — menu, help, profile. The menu is GENERATED from the live registry
// in three styles (classic / compact / detailed), with per-command help cards
// and per-category pages. Users pick a default with .menustyle.
import { fmtDuration, timeAgo, progressBar, mention, truncate, digitsOf } from '../core/utils.js'
import { levelInfo } from '../core/store.js'
import { menuBanner } from '../lib/media.js'
import { apiHealth } from '../lib/apiClient.js'
import fs from 'fs'
import path from 'path'

export const TAG_ICONS = {
  Core: '🏠', AI: '🧠', Admin: '🛡️', Economy: '🪙', Games: '🎮', Downloader: '⬇️',
  Converter: '🔄', Tools: '🧰', Search: '🔎', Fun: '🎉', Reminder: '⏰', Owner: '👑', Misc: '✨',
}
export const MENU_STYLES = ['classic', 'compact', 'detailed']
const TIPS = [
  'Earn coins with .daily and .work, then try .slots or .blackjack 🎰',
  'Group owners: .antilink on keeps invite-link spammers out 🛡️',
  'Set a repeating reminder: .every 1h drink water ⏰',
  'Reply to a photo with .sticker to turn it into a sticker 🏷️',
  'No AI key set? .ai still answers jokes, time and maths 🧠',
  'Try .ship @someone for a very scientific love reading 💘',
  'Group admins: .tagall [msg] mentions everyone at once 📢',
  'Type .menu detailed for every command with descriptions 📜',
]
const USAGES = {
  ai: '<question>', play: '<song or URL>', video: '<title or URL>', dl: '<URL>',
  weather: '<city>', wiki: '<topic>', qr: '<text/link>', remind: '<time> <text>', every: '<interval> <text>',
  calc: '<expression>', currency: '<amount> <FROM> <TO>', translate: '<lang> <text>', pay: '<@user> <amount>',
  rob: '<@user>', shop: '', buy: '<item id>', blackjack: '<bet>', slots: '<bet>', coinflip: '<heads|tails> <bet>',
  rps: '<rock|paper|scissors>', tagall: '[message]', hidetag: '<message>', mute: '<@user> [duration]',
  setprefix: '<symbol|reset>', broadcast: '<text>', report: '<text>', imgsearch: '<query>', short: '<url>',
}

function botName(ctx) { return ctx.store.data.settings.botName || ctx.config.botName }
function tagOrder(ctx, byTag) {
  return [...ctx.config.tagOrder.filter(t => byTag.has(t)), ...[...byTag.keys()].filter(t => !ctx.config.tagOrder.includes(t))]
}
export function cmdBadges(c) {
  const b = []
  if (c.ownerOnly) b.push('OWNER')
  if (c.adminOnly) b.push('ADMIN')
  if (c.groupOnly) b.push('GROUP')
  if (c.privateOnly) b.push('PRIVATE')
  if (c.premiumOnly) b.push('PREMIUM')
  if (c.botAdminOnly) b.push('BOT-ADMIN')
  return b.length ? `[${b.join('·')}]` : ''
}
const DIVIDER = '━━━━━━━━━━━━━━━━━━━━━━'
const BOLD_UPPER = '𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙'
const BOLD_LOWER = '𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳'
const BOLD_DIGITS = '𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗'
export function stylizeBold(s) {
  const up = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; const lo = 'abcdefghijklmnopqrstuvwxyz'; const di = '0123456789'
  return [...String(s)].map(ch => {
    if (up.includes(ch)) return [...BOLD_UPPER][up.indexOf(ch)]
    if (lo.includes(ch)) return [...BOLD_LOWER][lo.indexOf(ch)]
    if (di.includes(ch)) return [...BOLD_DIGITS][di.indexOf(ch)]
    return ch
  }).join('')
}
const cleanDisplayName = (s) => String(s || '').replace(/[*_~`]/g, '').trim().slice(0, 22)

export function commandCard(ctx, c) {
  const pfx = ctx.store.data.settings.prefix || ctx.config.prefixes[0]
  const lines = [
    `✦━━━ ⌨️ *${pfx}${c.name}* ━━━✦ ${cmdBadges(c)}`,
    `📝 ${c.desc || 'No description yet.'}`,
    `📂 ${c.tags?.[0] || 'Misc'} · 🔌 ${c.plugin}`,
  ]
  if (c.aliases?.length) lines.push(`🔀 Aliases: ${c.aliases.map(a => pfx + a).join(' ')}`)
  const meta = []
  if (c.cooldown) meta.push(`cooldown ${typeof c.cooldown === 'number' ? c.cooldown + 's' : c.cooldown}`)
  if (c.cost) meta.push(`cost ${c.cost} coins`)
  meta.push(`+${c.xp ?? 5} XP`)
  lines.push(`⚙️ ${meta.join(' · ')}`)
  lines.push(`⌨️ Usage: ${pfx}${c.name}${USAGES[c.name] ? ' ' + USAGES[c.name] : ''}`)
  lines.push(DIVIDER)
  // "Try it" hint for owner-ish commands makes the card safe to show anyone.
  if (c.ownerOnly) lines.push('👑 Owner-only command.')
  return lines.join('\n')
}

export function buildMenu(ctx, { category, style, command } = {}) {
  const name = botName(ctx); const pfx = ctx.store.data.settings.prefix || ctx.config.prefixes[0]
  const byTag = ctx.registry.byTag()
  const order = tagOrder(ctx, byTag)
  const total = ctx.registry.list().length

  if (command) {
    const c = ctx.registry.get(command)
    if (c) return commandCard(ctx, c)
  }

  const user = ctx.user || (ctx.sender ? ctx.store.data.users[ctx.sender] : null)
  const wantedStyle = MENU_STYLES.includes(style) ? style : (user?.menuStyle && MENU_STYLES.includes(user.menuStyle) ? user.menuStyle : 'classic')
  const focus = category ? order.find(t => t.toLowerCase() === String(category).toLowerCase()) : null
  const tags = focus ? [focus] : order

  const li = user ? levelInfo(user.xp || 0) : null
  const day = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400e3)
  const prettyName = stylizeBold(name)
  const dateStr = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  let out
  if (focus) {
    out = `✦━━━ ${TAG_ICONS[focus] || '✨'} ${stylizeBold(focus.toUpperCase())} ━━━✦\n${byTag.get(focus).length} commands · ${pfx}menu for everything`
  } else if (wantedStyle === 'compact') {
    out = `⚡ ${prettyName} · ${total} commands · prefix ${pfx}`
  } else if (wantedStyle === 'detailed') {
    out = `✦━━━ ⚡ ${prettyName} ━━━✦\n_${total} commands — every description below_`
  } else {
    const who = cleanDisplayName(ctx.pushName) || (ctx.sender ? `@${digitsOf(ctx.sender)}` : '')
    const stats = [
      who ? `👤 *${who}*${li ? ` · ⭐ Lv${li.level} · 🪙 ${user.coins || 0}` : ''}${ctx.sender && ctx.store.isPremium?.(ctx.sender) ? ' · 💎 Premium' : ''}` : null,
      `📅 ${dateStr}${ctx.startedAt ? ` · ⏱ ${fmtDuration(Date.now() - ctx.startedAt)}` : ''} · 🤖 ${ctx.store.data.settings.mode || 'public'}`,
      `⌨️ Prefix *${pfx}* · 📋 ${total} commands · v${ctx.config.version}`,
    ].filter(Boolean)
    out = [
      '✦━━━━━━━━━━━━━━━━━━✦',
      `⚡ ${prettyName} ⚡`,
      `_${ctx.config.tagline}_`,
      DIVIDER,
      ...stats,
      DIVIDER,
      `📂 ${order.map(t => `${TAG_ICONS[t] || '✨'}${t}`).join(' · ')}`,
    ].join('\n')
  }

  for (const tag of tags) {
    const cmds = byTag.get(tag) || []
    const icon = TAG_ICONS[tag] || '✨'
    const heading = `${icon} ${stylizeBold(tag.toUpperCase())} · ${cmds.length}`
    if (focus || wantedStyle === 'detailed') {
      const lines = cmds.map(c => `▸ *${pfx}${c.name}* — ${truncate(c.desc || '', 90)} ${cmdBadges(c)}`.trimEnd()).join('\n')
      out += focus ? `\n\n${lines}` : `\n\n${heading}\n${lines}`
    } else if (wantedStyle === 'compact') {
      out += `\n\n${heading}`
      for (let i = 0; i < cmds.length; i += 4) out += `\n${cmds.slice(i, i + 4).map(c => `${pfx}${c.name}`).join('  ')}`
    } else {
      out += `\n\n${heading}`
      for (let i = 0; i < cmds.length; i += 2) {
        const cells = cmds.slice(i, i + 2).map(c => `▸ ${pfx}${c.name}`)
        out += `\n│ ${cells.length === 2 ? cells[0].padEnd(17) + ' ' + cells[1] : cells[0]}`
      }
    }
  }

  if (wantedStyle === 'compact' && !focus) {
    out += `\n\n⚡ ${pfx}help <command> for details`
  } else if (focus) {
    out += `\n\n${DIVIDER}\n▸ ${pfx}help <command> · ${pfx}menu for everything`
  } else {
    out += `\n\n${DIVIDER}\n💡 ${TIPS[day % TIPS.length]}\n🧭 ${pfx}help <command> for details · ${pfx}menustyle to switch style`
  }
  return out
}

export function splitMessage(text, max = 3400) {
  const chunks = []; let cur = ''
  for (const line of String(text).split('\n')) {
    if (cur && cur.length + line.length + 1 > max) { chunks.push(cur); cur = '' }
    cur += (cur ? '\n' : '') + line
  }
  if (cur) chunks.push(cur)
  return chunks
}
export async function replyMenu(ctx, arg) {
  const raw = String(arg || '').trim()
  const low = raw.toLowerCase()
  const opts = {}
  if (MENU_STYLES.includes(low) || low === 'full') opts.style = low === 'full' ? 'detailed' : low
  else if (raw) {
    const byTag = ctx.registry.byTag()
    const cat = [...byTag.keys()].find(t => t.toLowerCase() === low)
    if (cat) opts.category = cat
    else if (ctx.registry.get(low)) opts.command = low
    else { await ctx.reply(`❓ No category or command “${truncate(raw, 40)}”.\nTry .menu for everything, or .help <command>.`); return }
  }
  for (const chunk of splitMessage(buildMenu(ctx, opts))) await ctx.reply(chunk)
}

export default {
  name: 'core', tags: ['Core'],
  commands: {
    menu: { aliases: ['commands'], desc: 'Show the menu: .menu [classic|compact|detailed|<category>]', handler: async (ctx) => replyMenu(ctx, ctx.text || '') },
    help: { desc: 'Command/category help: .help <command> or .help <category>', handler: async (ctx) => replyMenu(ctx, ctx.text || '') },
    menustyle: { desc: 'Your default menu style: .menustyle classic|compact|detailed|reset', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const a = (ctx.text || '').toLowerCase().trim()
      if (a === 'reset') delete u.menuStyle
      else if (MENU_STYLES.includes(a)) u.menuStyle = a
      else return ctx.reply(`Usage: .menustyle ${MENU_STYLES.join('|')}|reset\nstyle now: *${u.menuStyle || 'classic'}*`)
      ctx.store.save()
      await ctx.reply(`🎨 Menu style set to *${u.menuStyle || 'classic'}*. Send .menu to see it!`)
    } },
    imagemenu: { aliases: ['fullmenu', 'gifmenu'], desc: 'Animated NOVA menu GIF + the detailed text menu', handler: async (ctx) => {
      let sentGif = false
      try {
        const gif = await fs.promises.readFile(path.join(ctx.config.root, 'assets', 'nova-menu.gif'))
        await ctx.send({ image: gif, mimetype: 'image/gif', caption: `⚡ ${botName(ctx)} — full menu below 👇` })
        sentGif = true
      } catch (e) { console.error('[imagemenu] gif failed:', e.message) }
      if (!sentGif) {
        try {
          const banner = await menuBanner(botName(ctx), `${ctx.registry.list().length} commands • prefix ${ctx.store.data.settings.prefix || ctx.config.prefixes[0]}`)
          await ctx.sendImage(banner, `⚡ ${botName(ctx)} — full menu below 👇`)
        } catch (e) { console.error('[imagemenu] banner failed:', e.message) }
      }
      await replyMenu(ctx, 'detailed')
    } },
    apiinfo: { aliases: ['api'], desc: 'Status of the built-in custom API server', handler: async (ctx) => {
      let line = '🔌 Custom API server is *offline* (direct fallbacks still work).'
      try {
        const h = await apiHealth(ctx.config)
        if (h?.ok) line = `🔌 Custom API *online* ⚡\n🌐 ${ctx.config.api.baseUrl}\n📚 Docs: ${ctx.config.api.baseUrl}/api\n⏱ API uptime: ${fmtDuration(h.uptimeMs || 0)} • Plugins served: ${h.plugins ?? '?'} • Commands: ${h.commands ?? '?'}`
      } catch {}
      await ctx.reply(line)
    } },
    ping: { aliases: ['speed'], desc: 'Bot response speed', handler: async (ctx) => {
      const t = Date.now(); await ctx.reply('🏓 Pinging…'); await ctx.reply(`⚡ *Pong!* ${Date.now() - t}ms`)
    } },
    alive: { desc: 'Is the bot alive?', handler: async (ctx) => ctx.reply(`✅ *${botName(ctx)} is alive!*\n⏱ Uptime: ${fmtDuration(Date.now() - ctx.startedAt)}\n📊 Commands served: ${ctx.store.data.stats.commands}`) },
    runtime: { aliases: ['botinfo', 'info'], desc: 'Bot runtime information', handler: async (ctx) => {
      const s = ctx.store.data
      await ctx.reply(`╭─「 *${botName(ctx)}* ⚡ 」\n│ Version: ${ctx.config.version}\n│ Uptime: ${fmtDuration(Date.now() - ctx.startedAt)} (since ${new Date(s.stats.startedAt).toLocaleString()})\n│ Commands served: ${s.stats.commands}\n│ Unique users: ${Object.keys(s.users).length}\n│ Chats seen: ${Object.keys(s.chats).length}\n│ Plugins: ${ctx.registry.plugins.length} • Commands: ${ctx.registry.list().length}\n│ Mode: ${s.settings.mode}\n│ Node: ${process.version}\n╰──────────────────`)
    } },
    owner: { desc: 'Who owns this bot?', handler: async (ctx) => ctx.reply(`👑 *Owner:* ${ctx.config.ownerName}\n📱 Number: ${ctx.config.owners[0] ? '+' + ctx.config.owners[0] : '(set OWNER_NUMBER in .env)'}\n💬 Use .report <text> to reach them — reports are stored and shown with .reports (owner).`) },
    support: { desc: 'Support / community links', handler: async (ctx) => ctx.reply(`🛟 Support: ${ctx.config.links.support || 'ask the owner in chat'}\n📣 Channel: ${ctx.config.links.channel || '—'}`) },
    report: { aliases: ['suggest', 'feedback'], desc: 'Send a report/suggestion to the owner: .report <text>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply(`Usage: .report <text>`)
      const id = `R${Math.floor(Math.random() * 9000) + 1000}`
      ctx.store.data.reports.push({ id, from: ctx.sender, chat: ctx.chat, text: truncate(ctx.text, 500), at: Date.now() })
      ctx.store.save()
      await ctx.reply(`✅ Report *${id}* sent to the owner. Thanks!`)
    } },
    profile: { aliases: ['myprofile'], desc: 'Your NOVA profile card', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName); const li = levelInfo(u.xp)
      await ctx.reply(`╭─「 *Profile* 👤 」\n│ ${u.name || ctx.pushName || mention(ctx.sender)}\n│ 🪙 Coins: ${u.coins} ${u.shieldUntil > Date.now() ? '\n│ 🛡️ Shield active' : ''}\n│ ⭐ Level ${li.level} • XP ${u.xp}\n│ ${progressBar(li.progress)} ${Math.floor(li.progress * 100)}%\n│ 🏆 Commands used: ${u.cmdCount || 0}\n│ 💎 Premium: ${ctx.store.isPremium(ctx.sender) ? 'YES' : 'no'}\n│ 📅 Joined ${timeAgo(u.createdAt)}\n╰──────────────────`)
    } },
    rank: { aliases: ['level'], desc: 'Your level card', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName); const li = levelInfo(u.xp)
      await ctx.reply(`⭐ *Level ${li.level}*\nXP: ${u.xp} / ${li.next}\n${progressBar(li.progress, 20)} ${Math.floor(li.progress * 100)}%\nNext level at ${li.next} XP — keep chatting & using commands!`)
    } },
  },
}
