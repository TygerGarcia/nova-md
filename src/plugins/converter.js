// Converter — sticker maker, audio effects, mp3 extraction, image filters, text art. (ffmpeg under the hood)
import { bufferToSticker, audioEffect, toMp3, imageFilter, textToImage, audioFxNames, imageFilterNames } from '../lib/media.js'
import { truncate } from '../core/utils.js'

export default {
  name: 'converter', tags: ['Converter'],
  commands: {
    sticker: { aliases: ['stiker', 's'], desc: 'Make a sticker from a photo/video (reply or caption)', handler: async (ctx) => {
      await ctx.react('🏷️')
      const buf = await ctx.downloadAny().catch(async () => { throw new Error('Reply to an image/video/sticker, or send one with caption .sticker') })
      const isVideo = !!ctx.content?.videoMessage || !!ctx.quoted?.content?.videoMessage
      const isSticker = !!ctx.content?.stickerMessage || !!ctx.quoted?.content?.stickerMessage
      const out = isSticker ? buf : await bufferToSticker(buf, { isVideo })
      await ctx.sendSticker(out)
    } },
    tomp3: { desc: 'Convert audio/video to MP3 (reply to media)', handler: async (ctx) => {
      const buf = await ctx.downloadAny()
      const out = await toMp3(buf)
      await ctx.send({ audio: out, mimetype: 'audio/mpeg', fileName: 'nova.mp3' })
    } },
    bass: { desc: 'Bass boost audio (reply to audio): .bass', handler: async (ctx) => fx(ctx, 'bass') },
    nightcore: { desc: 'Nightcore effect on audio', handler: async (ctx) => fx(ctx, 'nightcore') },
    robot: { desc: 'Robot voice effect on audio', handler: async (ctx) => fx(ctx, 'robot') },
    reverse: { desc: 'Reverse audio', handler: async (ctx) => fx(ctx, 'reverse') },
    slow: { desc: 'Slow down audio', handler: async (ctx) => fx(ctx, 'slow') },
    speed: { desc: 'Speed up audio', handler: async (ctx) => fx(ctx, 'speed') },
    echo: { desc: 'Echo effect on audio', handler: async (ctx) => fx(ctx, 'echo') },
    fxlist: { desc: 'All audio effects & image filters', handler: async (ctx) => ctx.reply(`🔊 *Audio effects:* ${audioFxNames.join(', ')}\nUse: reply to audio with .bass / .nightcore / .robot / .reverse / .slow / .speed / .echo\n\n🖼️ *Image filters:* ${imageFilterNames.join(', ')}\nUse: reply to a photo with .filter <name>`) },
    filter: { desc: 'Apply an image filter: reply to photo with .filter grayscale', handler: async (ctx) => {
      const buf = await ctx.downloadAny()
      const out = await imageFilter(buf, (ctx.text || 'grayscale').trim())
      await ctx.sendImage(out, `✨ Filter: ${ctx.text || 'grayscale'}`)
    } },
    toimg: { aliases: ['toimage'], desc: 'Sticker → image (reply to a sticker)', handler: async (ctx) => {
      const buf = await ctx.downloadAny()
      // Stickers are webp; resend as an image — WhatsApp converts on display.
      await ctx.sendImage(buf, '🖼️ Converted from sticker')
    } },
    textart: { aliases: ['textmaker', 'quoteimg'], desc: 'Big text image: .textart <text>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .textart <text>')
      const buf = await textToImage(truncate(ctx.text, 60))
      await ctx.sendImage(buf, '✨ NOVA text maker')
    } },
    take: { aliases: ['renamepack'], desc: 'Re-send a sticker with new pack info in the caption', handler: async (ctx) => {
      const buf = await ctx.downloadAny()
      await ctx.sendSticker(buf)
      await ctx.reply(`🏷️ Pack: ${truncate(ctx.text || 'NOVA Pack', 60)}`)
    } },
  },
}
async function fx(ctx, name) {
  await ctx.react('🔊')
  const buf = await ctx.downloadAny()
  const out = await audioEffect(buf, name)
  await ctx.sendAudio(out, true)
}
