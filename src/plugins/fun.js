// Fun — jokes, ship meter, 8ball, animals, anime pics, memes, text toys.
import { pick, randInt, hashRatio, mention, truncate } from '../core/utils.js'
import { catPic, dogPic, waifuPic, randomMeme, sendUrlPicture } from '../lib/api.js'

const JOKES = [
  'Why did the skeleton skip the party? He had no body to go with.',
  'I only know 25 letters of the alphabet. I don\'t know y.',
  'Why don\'t scientists trust atoms? Because they make up everything.',
  'What do you call a fish without eyes? A fsh.',
  'Why did the math book look sad? Too many problems.',
  'Parallel lines have so much in common… shame they\'ll never meet.',
  'I told my suitcase there would be no vacation this year. Now I\'m dealing with emotional baggage.',
  'Scene: a scarecrow wins an award. He was outstanding in his field.',
]
const FACTS = [
  'Honey never spoils — archaeologists found 3,000-year-old honey in Egyptian tombs that\'s still edible.',
  'Octopuses have three hearts and blue blood.',
  'Bananas are berries, but strawberries (botanically) are not.',
  'Sea otters hold hands while sleeping so they don\'t drift apart.',
  'A day on Venus is longer than a year on Venus.',
  'Wombat poop is cube-shaped.',
  'The first computer bug was a real moth found in a Harvard relay in 1947.',
]
const QUOTES = [
  '“The best way to predict the future is to invent it.” — Alan Kay',
  '“Simplicity is the soul of efficiency.” — Austin Freeman',
  '“First, solve the problem. Then, write the code.” — John Johnson',
  '“Whether you think you can or you think you can\'t, you\'re right.” — Henry Ford',
  '“Done is better than perfect.” — Sheryl Sandberg',
]
const INSULTS = ['You\'re about as useful as a screen door on a submarine.', 'Your code has more bugs than a jungle.', 'If brains were dynamite, you couldn\'t blow your nose.', 'You\'re the reason the gene pool needs a lifeguard.']
const COMPLIMENTS = ['You have the best ideas in this chat.', 'Your energy could power the whole group.', 'Genuinely, you\'re smarter than you let on.', 'That was a great message — 10/10.']

export default {
  name: 'fun', tags: ['Fun'],
  commands: {
    joke: { desc: 'Random joke', handler: async (ctx) => ctx.reply(`😂 ${pick(JOKES)}`) },
    fact: { aliases: ['didyouknow'], desc: 'Random fact', handler: async (ctx) => ctx.reply(`🤓 ${pick(FACTS)}`) },
    quote: { desc: 'Inspirational quote', handler: async (ctx) => ctx.reply(`💬 ${pick(QUOTES)}`) },
    insult: { desc: 'Playful insult: .insult @user', handler: async (ctx) => { const t = ctx.targetJid(); await ctx.reply(`${t ? mention(t) + ' ' : ''}${pick(INSULTS)}`) } },
    compliment: { desc: 'Compliment someone: .compliment @user', handler: async (ctx) => { const t = ctx.targetJid(); await ctx.reply(`${t ? mention(t) + ' ' : ''}${pick(COMPLIMENTS)} 💖`) } },
    ship: { aliases: ['lovemeter', 'love'], desc: 'Love meter: .ship @user (or reply)', handler: async (ctx) => {
      const t = ctx.targetJid()
      if (!t || t === ctx.sender) return ctx.reply('Usage: .ship @user (tag them or reply to their message)')
      const pct = Math.floor(hashRatio([ctx.sender, t].sort().join('|')) * 100)
      const hearts = '❤️'.repeat(Math.max(0, Math.min(10, Math.round(pct / 10))))
      await ctx.reply(`💘 *Ship meter*\n${mention(ctx.sender)} + ${mention(t)}\n${hearts || '💔'}\n*${pct}%* match — ${pct > 80 ? 'wedding when?' : pct > 50 ? 'there\'s a spark ✨' : pct > 25 ? 'friendzone energy' : 'ouch. even the bot felt that.'}`)
    } },
    ball8: { aliases: ['8ball'], desc: 'Magic 8-ball: .8ball <question>', handler: async (ctx) => {
      const answers = ['Yes, definitely.', 'Without a doubt.', 'Ask again later.', 'Signs point to yes.', ' error 404: answer not found.', 'My sources say no.', 'Very likely.', 'Don\'t count on it.']
      await ctx.reply(`🎱 ${ctx.text ? `_“${truncate(ctx.text, 80)}”_\n` : ''}${pick(answers).trim()}`)
    } },
    coin: { desc: 'Flip a coin', handler: async (ctx) => ctx.reply(`🪙 ${Math.random() < 0.5 ? 'Heads!' : 'Tails!'}`) },
    dice: { desc: 'Roll a dice', handler: async (ctx) => ctx.reply(`🎲 You rolled a *${randInt(1, 6)}*`) },
    rate: { desc: 'Rate anything 0–10: .rate <thing>', handler: async (ctx) => {
      const label = ctx.text || 'that'
      const r = Math.floor(hashRatio(label + ctx.sender) * 100) / 10
      await ctx.reply(`📊 I rate *${truncate(label, 60)}* a ${r}/10.`)
    } },
    mock: { aliases: ['mocking'], desc: 'Mocking text: .mock <text>', handler: async (ctx) => {
      if (!ctx.text) return ctx.reply('Usage: .mock <text>')
      await ctx.reply([...ctx.text].map((c, i) => i % 2 ? c.toUpperCase() : c.toLowerCase()).join(''))
    } },
    cat: { desc: 'Random cat pic', handler: async (ctx) => { const u = await catPic(); if (!u) throw new Error('Cat API is having a nap, try again'); await sendUrlPicture(ctx, u, '🐱 Meow!') } },
    dog: { desc: 'Random dog pic', handler: async (ctx) => { const u = await dogPic(); if (!u) throw new Error('Dog API is chasing its tail, try again'); await sendUrlPicture(ctx, u, '🐶 Woof!') } },
    waifu: { aliases: ['neko', 'animepic'], desc: 'Random anime pic', handler: async (ctx) => { const u = await waifuPic(ctx.cmdName); if (!u) throw new Error('Anime API unavailable right now'); await sendUrlPicture(ctx, u, '✨') } },
    meme: { aliases: ['memes'], desc: 'Random meme', handler: async (ctx) => { const m = await randomMeme(); if (!m) throw new Error('Meme API unavailable'); await sendUrlPicture(ctx, m.url, m.title ? truncate(m.title, 90) : '😂') } },
    colorvalue: { aliases: ['hex'], desc: 'Hex colour info: .hex FF5733', handler: async (ctx) => {
      const hex = (ctx.text || '').replace('#', '').trim()
      if (!/^[0-9a-fA-F]{6}$/.test(hex)) return ctx.reply('Usage: .hex <RRGGBB> e.g. .hex FF5733')
      const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16)
      await ctx.reply(`🎨 #${hex.toUpperCase()}\nRGB: ${r}, ${g}, ${b}`)
    } },
  },
}
