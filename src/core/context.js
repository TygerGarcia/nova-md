// Message unwrapping + the `ctx` object every plugin handler receives.
import { digitsOf, isGroupJid, toUserJid, mention } from './utils.js'

export function unwrapContent(message) {
  let c = message || {}
  for (let depth = 0; depth < 6; depth++) {
    const inner = c.ephemeralMessage?.message || c.viewOnceMessage?.message || c.viewOnceMessageV2?.message || c.viewOnceMessageV2Extension?.message
    if (!inner) break
    c = inner
  }
  return c
}
export function extractBody(content) {
  if (!content) return ''
  return content.conversation
    || content.extendedTextMessage?.text
    || content.imageMessage?.caption
    || content.videoMessage?.caption
    || content.documentMessage?.caption
    || content.buttonsResponseMessage?.selectedButtonId
    || content.listResponseMessage?.singleSelectReply?.selectedRowId
    || ''
}
export function getQuoted(content) {
  const info = content?.extendedTextMessage?.contextInfo
  if (!info?.quotedMessage) return null
  return {
    id: info.stanzaId || '',
    participant: info.participant || '',
    content: unwrapContent(info.quotedMessage),
  }
}
const mediaOf = (content) => content?.imageMessage || content?.videoMessage || content?.audioMessage || content?.documentMessage || content?.stickerMessage

export function buildCtx({ sock, msg, store, config, groupMeta = null, registry = null, startedAt = 0 }) {
  const key = msg.key || {}
  const chat = key.remoteJid || ''
  const sender = key.participant || key.remoteJid || ''
  const content = unwrapContent(msg.message)
  const quoted = getQuoted(content)
  const isGroup = isGroupJid(chat)
  const participants = groupMeta?.participants || []
  const partOf = (jid) => participants.find(p => (p.id || p.jid) === jid || digitsOf(p.id || p.jid) === digitsOf(jid))
  const isAdmin = isGroup ? !!partOf(sender)?.admin : false
  const botJid = sock?.user?.id || ''
  const isBotAdmin = isGroup ? !!partOf(botJid)?.admin : false

  const ctx = {
    sock, msg, key, store, config, registry, startedAt,
    chat, sender, content, quoted, isGroup, groupMeta, participants,
    isAdmin, isBotAdmin, pushName: msg.pushName || '',
    body: extractBody(content),
    args: [], text: '',
    reply: async (text, opts = {}) => sock.sendMessage(chat, { text: String(text) }, opts.quoted === false ? {} : { quoted: msg }),
    react: async (emoji) => { try { return await sock.sendMessage(chat, { react: { text: emoji, key: msg.key } }) } catch { return null } },
    edit: async (text) => sock.sendMessage(chat, { text: String(text), edit: msg.key }),
    send: async (contentPayload, opts = {}) => sock.sendMessage(chat, contentPayload, opts.quoted === false ? {} : { quoted: msg }),
    sendImage: async (image, caption = '') => ctx.send({ image, caption }),
    sendVideo: async (video, caption = '') => ctx.send({ video, caption }),
    sendAudio: async (audio, ptt = false) => ctx.send({ audio, ptt, mimetype: 'audio/ogg; codecs=opus' }),
    sendSticker: async (sticker) => ctx.send({ sticker }),
    sendDoc: async (document, fileName = 'file', mimetype = 'application/octet-stream', caption = '') => ctx.send({ document, fileName, mimetype, caption }),
    deleteMsg: async (targetKey = msg.key) => sock.sendMessage(chat, { delete: targetKey }),
    mentionText: (jid) => mention(jid),
    // Resolve a target user: mentioned @number > replied author > first arg that looks like a number.
    targetJid() {
      const mentioned = content?.extendedTextMessage?.contextInfo?.mentionedJid || []
      if (mentioned[0]) return mentioned[0]
      if (quoted?.participant) return quoted.participant
      const hit = (ctx.args || []).find(a => String(a).replace(/\D/g, '').length >= 7)
      return hit ? toUserJid(hit) : ''
    },
    downloadMedia: async (targetMsg) => {
      const B = await import('@whiskeysockets/baileys')
      const fn = B.downloadMediaMessage
      if (!fn) throw new Error('Media download is not available in this Baileys build')
      return fn(targetMsg, 'buffer', {}, { logger: { info() {}, warn() {}, error() {}, debug() {}, trace() {}, child: () => ({}) }, reuploadRequest: async (m) => { try { return await sock.updateMediaMessage(m) } catch { return m } } })
    },
    async downloadQuoted() {
      if (!quoted) throw new Error('Reply to a photo/video/audio/sticker/document first')
      const fake = { key: { remoteJid: chat, id: quoted.id, participant: quoted.participant || sender }, message: quoted.content }
      return ctx.downloadMedia(fake)
    },
    async downloadSelf() {
      if (!mediaOf(content)) throw new Error('Send a photo/video/audio/sticker with the command as its caption')
      return ctx.downloadMedia(msg)
    },
    async downloadAny() {
      if (quoted && mediaOf(quoted.content)) return ctx.downloadQuoted()
      return ctx.downloadSelf()
    },
  }
  return ctx
}
