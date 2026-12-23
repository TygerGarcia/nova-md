// AI plugin — MindChain chat with per-user memory + optional always-on chat mode (private chats).
import { askAI } from '../lib/ai.js'
import { truncate } from '../core/utils.js'

async function chat(ctx, prompt) {
  if (!prompt) return ctx.reply('💬 Ask me anything: .ai <question>')
  await ctx.react('🧠')
  const { answer } = await askAI({ store: ctx.store, config: ctx.config, userJid: ctx.sender, prompt, pushName: ctx.pushName })
  await ctx.reply(truncate(answer, 3800))
}

export default {
  name: 'ai', tags: ['AI'],
  // Non-command messages from users who enabled .aichat (private chats only) get an AI reply.
  onMessage: async (ctx) => {
    if (ctx.isGroup) return false
    const u = ctx.store.data.users[ctx.sender]
    if (!u?.aiChat || !ctx.body?.trim()) return false
    await chat(ctx, ctx.body.trim())
    return true
  },
  commands: {
    ai: { aliases: ['gpt', 'chat', 'ask'], desc: 'Ask the AI: .ai <question>', cooldown: 3, react: '🧠', handler: async (ctx) => chat(ctx, ctx.text) },
    aichat: { aliases: ['automode'], desc: 'Toggle always-reply AI mode in this private chat: .aichat on/off', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const arg = (ctx.text || '').toLowerCase()
      u.aiChat = arg === 'off' ? false : arg === 'on' ? true : !u.aiChat
      ctx.store.save()
      await ctx.reply(u.aiChat ? '🤖 AI chat mode *ON* — just send me a message here and I\'ll reply. .aichat off to stop.' : '🤖 AI chat mode *OFF*.')
    } },
    story: { aliases: ['aistory'], desc: '💎 Premium: AI story — .story <topic>', premiumOnly: true, cooldown: 10, handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .story <topic>')
      await ctx.react('📖')
      const { answer } = await askAI({ store: ctx.store, config: ctx.config, userJid: ctx.sender, prompt: `Write a short original story (under 200 words) about: ${ctx.text}`, pushName: ctx.pushName })
      await ctx.reply(truncate(answer, 3800))
    } },
    clearai: { aliases: ['forget'], desc: 'Clear your AI conversation memory', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName); u.aiHistory = []; ctx.store.save()
      await ctx.reply('🧹 Memory cleared. Fresh start!')
    } },
  },
}
