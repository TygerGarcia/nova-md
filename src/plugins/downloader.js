// Downloader — powered by yt-dlp (YouTube/IG/TikTok/X/… anything yt-dlp supports).
import { downloadYt, ytSearch, isUrl } from '../lib/downloader.js'
import { fmtBytes } from '../core/utils.js'

async function generic(ctx, label) {
  if (!isUrl(ctx.text)) return ctx.reply(`Usage: .${label} <URL>`)
  await ctx.reply('⬇️ Downloading…')
  const r = await downloadYt(ctx.text, { audio: false, maxMB: ctx.config.limits.maxDownloadMB })
  await ctx.sendVideo(r.buffer, r.fileName)
}

export default {
  name: 'downloader', tags: ['Downloader'],
  commands: {
    play: { aliases: ['song', 'audio'], desc: 'Play/download audio: .play <title or URL>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .play <song name or YouTube URL>')
      await ctx.react('🎵'); await ctx.reply('🎵 Downloading audio…')
      const r = await downloadYt(ctx.text, { audio: true, maxMB: ctx.config.limits.maxDownloadMB })
      await ctx.sendAudio(r.buffer, false)
      await ctx.reply(`🎧 ${r.fileName} (${fmtBytes(r.buffer.length)})\n${r.url}`)
    } },
    video: { aliases: ['mp4', 'ytvideo'], desc: 'Download video: .video <title or URL>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .video <title or URL>')
      await ctx.react('🎬'); await ctx.reply('🎬 Downloading video (up to 720p)…')
      const r = await downloadYt(ctx.text, { audio: false, maxMB: ctx.config.limits.maxDownloadMB })
      await ctx.sendVideo(r.buffer, r.fileName)
    } },
    dl: { desc: 'Generic download (audio or video auto): .dl <URL>', handler: async (ctx) => {
      if (!isUrl(ctx.text)) return ctx.reply('Usage: .dl <URL> — for songs by name use .play')
      await ctx.reply('⬇️ Downloading…')
      const r = await downloadYt(ctx.text, { audio: false, maxMB: ctx.config.limits.maxDownloadMB })
      await ctx.sendVideo(r.buffer, r.fileName)
    } },
    ytsearch: { aliases: ['yt', 'searchyt'], desc: 'Search YouTube: .ytsearch <query>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .ytsearch <query>')
      await ctx.react('🔎')
      const res = await ytSearch(ctx.text, 6)
      if (!res.length) return ctx.reply('🔎 Nothing found.')
      await ctx.reply('🔎 *YouTube results*\n' + res.map((r, i) => `${i + 1}. *${r.title}*\n   ${r.url}${r.duration ? ` • ⏱ ${Math.floor(r.duration / 60)}:${String(r.duration % 60).padStart(2, '0')}` : ''}`).join('\n') + `\n\n▶️ Get one: .play <number or title> — use the URL with .play/.video`)
    } },
    igdl: { aliases: ['instagram'], desc: 'Download Instagram post: .igdl <URL>', handler: async (ctx) => generic(ctx, 'igdl') },
    tiktok: { aliases: ['ttdl'], desc: 'Download TikTok: .tiktok <URL>', handler: async (ctx) => generic(ctx, 'tiktok') },
    fbdl: { aliases: ['facebook'], desc: 'Download Facebook video: .fbdl <URL>', handler: async (ctx) => generic(ctx, 'fbdl') },
  },
}
