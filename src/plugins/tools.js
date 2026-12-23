// Tools — weather, wiki, currency, translate, QR, calc, hashes, text fonts, image search, IDs.
import { calc, fmtNum, truncate, fmtDuration } from '../core/utils.js'
import { weather, wikiSummary, convertCurrency, translateText, shortUrl, commonsImages, sendUrlPicture } from '../lib/api.js'
import { apiQrPng } from '../lib/apiClient.js'
import crypto from 'crypto'

const FONTS = {
  bold: '𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗',
  italic: '𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧',
  mono: '𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿',
  script: '𝒜𝐵𝒞𝒟𝐸𝐹𝒢𝐻𝐼𝒥𝒦𝐿𝑀𝒩𝒪𝒫𝒬𝑅𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵𝒶𝒷𝒸𝒹𝑒𝒻𝑔𝒽𝒾𝒿𝓀𝓁𝓂𝓃𝑜𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏',
}
export function applyFont(style, text) {
  const map = FONTS[style]; if (!map) return null
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; const lower = 'abcdefghijklmnopqrstuvwxyz'; const digits = '0123456789'
  const glyphs = [...map]
  const upGlyphs = glyphs.slice(0, 26); const loGlyphs = glyphs.slice(26, 52); const diGlyphs = glyphs.slice(52, 62)
  return [...text].map(ch => {
    if (upper.includes(ch)) return upGlyphs[upper.indexOf(ch)] || ch
    if (lower.includes(ch)) return loGlyphs[lower.indexOf(ch)] || ch
    if (digits.includes(ch) && diGlyphs[digits.indexOf(ch)]) return diGlyphs[digits.indexOf(ch)]
    if (ch === ' ') return ' '
    return ch
  }).join('')
}

export default {
  name: 'tools', tags: ['Tools'],
  commands: {
    time: { aliases: ['date', 'today'], desc: 'Current date/time (optionally a timezone): .time Asia/Kolkata', handler: async (ctx) => {
      const tz = ctx.text || undefined
      try { await ctx.reply(`🕒 ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'medium', timeZone: tz }).format(new Date())}${tz ? ` (${tz})` : ''}`) }
      catch { await ctx.reply(`🕒 ${new Date().toLocaleString()} (bad timezone — try Asia/Kolkata, UTC, America/New_York)`) }
    } },
    calc: { aliases: ['math', 'calculate'], desc: 'Calculator: .calc (2+3)*4 or .calc sqrt(144)', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .calc <expression> e.g. .calc 15% tip → .calc 200*0.15')
      try { await ctx.reply(`🧮 *${ctx.text}* = *${fmtNum(calc(ctx.text))}*`) } catch (e) { await ctx.reply(`❌ ${e.message}`) }
    } },
    weather: { aliases: ['wtr'], desc: 'Weather: .weather <city>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .weather <city>')
      await ctx.reply(await weather(ctx.text))
    } },
    wiki: { aliases: ['wikipedia'], desc: 'Wikipedia summary: .wiki <topic>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .wiki <topic>')
      const { text, thumb } = await wikiSummary(ctx.text)
      if (thumb) { try { return await sendUrlPicture(ctx, thumb, truncate(text, 800)) } catch {} }
      await ctx.reply(text)
    } },
    currency: { aliases: ['convert'], desc: 'Convert money: .currency 100 USD INR', handler: async (ctx) => {
      const [amtRaw, from, to] = (ctx.text || '').split(/\s+/)
      const amt = parseFloat(amtRaw)
      if (!amt || !from || !to) return ctx.reply('Usage: .currency <amount> <FROM> <TO> e.g. .currency 10 USD EUR')
      await ctx.reply(await convertCurrency(amt, from, to))
    } },
    translate: { aliases: ['tr'], desc: 'Translate: .translate <lang code> <text> (e.g. .translate es hello)', handler: async (ctx) => {
      const m = ctx.text.match(/^(\S+)\s+([\s\S]+)$/)
      if (!m) return ctx.reply('Usage: .translate <lang> <text> — codes: en es fr de hi ja zh ar')
      await ctx.reply(`🌐 ${await translateText(m[2], m[1])}`)
    } },
    qr: { desc: 'QR code image (via NOVA custom API): .qr <text or link>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .qr <text>')
      try {
        const png = await apiQrPng(ctx.text, ctx.config)
        return await ctx.sendImage(png, `🔳 QR: ${truncate(ctx.text, 100)}`)
      } catch { /* custom API offline → external QR service fallback */ }
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(ctx.text)}`
      await sendUrlPicture(ctx, url, `🔳 QR: ${truncate(ctx.text, 100)}`)
    } },
    short: { aliases: ['shorten', 'shorturl'], desc: 'Shorten a URL: .short <url>', handler: async (ctx) => {
      if (!/^https?:\/\//.test(ctx.text || '')) return ctx.reply('Usage: .short <https://…>')
      await ctx.reply(`🔗 ${await shortUrl(ctx.text)}`)
    } },
    imgsearch: { aliases: ['images', 'picsearch'], desc: 'Search free images (Wikimedia): .imgsearch <query>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .imgsearch <query>')
      const imgs = await commonsImages(ctx.text, 3)
      if (!imgs.length) return ctx.reply('🔎 No images found.')
      for (const im of imgs) { try { await sendUrlPicture(ctx, im.url, im.title ? truncate(im.title, 80) : '') } catch {} }
    } },
    base64: { desc: 'Base64 encode/decode: .base64 enc <text> | .base64 dec <...> ', handler: async (ctx) => {
      const m = ctx.text.match(/^(enc|dec)\s+([\s\S]+)$/i)
      if (!m) return ctx.reply('Usage: .base64 enc <text>  or  .base64 dec <base64>')
      const out = m[1].toLowerCase() === 'enc' ? Buffer.from(m[2]).toString('base64') : Buffer.from(m[2], 'base64').toString('utf8')
      await ctx.reply(truncate(out, 3000) || '(empty)')
    } },
    hash: { desc: 'SHA-256 hash: .hash <text>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .hash <text>')
      await ctx.reply(`#️⃣ SHA256\n${crypto.createHash('sha256').update(ctx.text).digest('hex')}`)
    } },
    uuid: { desc: 'Generate a UUID', handler: async (ctx) => ctx.reply(`🆔 ${crypto.randomUUID()}`) },
    password: { aliases: ['passgen'], desc: 'Strong random password: .password [length]', handler: async (ctx) => {
      const len = Math.min(64, Math.max(8, parseInt(ctx.text, 10) || 16))
      const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*'
      const pw = [...crypto.randomBytes(len)].map(b => chars[b % chars.length]).join('')
      await ctx.reply(`🔐 \`${pw}\`\n(${len} chars — don't share it!)`)
    } },
    font: { desc: 'Fancy text: .font bold|italic|mono|script <text>', handler: async (ctx) => {
      const m = ctx.text.match(/^(\S+)\s+([\s\S]+)$/)
      if (!m || !applyFont(m[1].toLowerCase(), m[2])) return ctx.reply('Usage: .font bold|italic|mono|script <text>')
      await ctx.reply(applyFont(m[1].toLowerCase(), m[2]))
    } },
    id: { desc: 'Show chat/user IDs (useful for setup)', handler: async (ctx) => ctx.reply(`🆔 Chat: ${ctx.chat}\n👤 You: ${ctx.sender}${ctx.quoted ? `\n💬 Quoted author: ${ctx.quoted.participant || '?'}\n💬 Quoted id: ${ctx.quoted.id}` : ''}`) },
    save: { desc: 'Re-send quoted media here (status/view-once saver)', handler: async (ctx) => {
      const wrap = ctx.quoted?.content || ctx.content
      const buf = await ctx.downloadAny()
      if (wrap.stickerMessage) return ctx.sendSticker(buf)
      if (wrap.audioMessage) return ctx.sendAudio(buf, !!wrap.audioMessage.ptt)
      if (wrap.videoMessage) return ctx.sendVideo(buf, '')
      if (wrap.documentMessage) return ctx.sendDoc(buf, wrap.documentMessage.fileName || 'file', wrap.documentMessage.mimetype || 'application/octet-stream', '')
      return ctx.sendImage(buf, '')
    } },
    uptime: { desc: 'Bot uptime', handler: async (ctx) => ctx.reply(`⏱️ Uptime: ${fmtDuration(Date.now() - ctx.startedAt)}`) },
  },
}
