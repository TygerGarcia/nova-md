// Arena games — session-based (guess, trivia, tictactoe, blackjack, hangman) + instant (rps).
import { pick, randInt, shuffle } from '../core/utils.js'
import { startSession, getSession, endSession, rpsWinner, tttWinner, botMove, newDeck, handValue, cardLabel } from '../lib/games.js'

const TRIVIA = [
  { q: 'What is the capital of France?', a: 'Paris', opts: ['London', 'Paris', 'Rome', 'Berlin'] },
  { q: 'Which planet is known as the Red Planet?', a: 'Mars', opts: ['Venus', 'Mars', 'Jupiter', 'Mercury'] },
  { q: 'What is 9 × 8?', a: '72', opts: ['64', '72', '81', '69'] },
  { q: 'Who wrote Romeo and Juliet?', a: 'William Shakespeare', opts: ['Charles Dickens', 'Jane Austen', 'William Shakespeare', 'Mark Twain'] },
  { q: 'What is the chemical symbol for gold?', a: 'Au', opts: ['Ag', 'Gd', 'Au', 'Go'] },
  { q: 'Which ocean is the largest?', a: 'Pacific', opts: ['Atlantic', 'Indian', 'Arctic', 'Pacific'] },
  { q: 'How many sides does a hexagon have?', a: '6', opts: ['5', '6', '7', '8'] },
  { q: 'Which animal is known as man\'s best friend?', a: 'Dog', opts: ['Cat', 'Dog', 'Horse', 'Parrot'] },
  { q: 'What gas do plants absorb from the air?', a: 'Carbon dioxide', opts: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Helium'] },
  { q: 'Which country is home to kangaroos?', a: 'Australia', opts: ['India', 'Australia', 'Brazil', 'Canada'] },
  { q: 'H2O is the chemical formula for what?', a: 'Water', opts: ['Salt', 'Water', 'Oxygen', 'Hydrogen'] },
  { q: 'Which is the smallest prime number?', a: '2', opts: ['1', '2', '3', '0'] },
]
const WORDS = ['galaxy', 'nebula', 'phoenix', 'thunder', 'quantum', 'puzzle', 'harbour', 'velvet', 'orbit', 'cascade', 'mystery', 'lantern']
const RPS = { rock: '🪨', paper: '📄', scissors: '✂️' }
const renderTtt = (b) => [0, 1, 2].map(r => [0, 1, 2].map(c => b[r * 3 + c] || (r * 3 + c + 1)).join(' │ ')).join('\n─────┼─────┼─────\n')

async function reward(ctx, jid, amt) {
  const u = ctx.store.ensureUser(jid, jid === ctx.sender ? ctx.pushName : '')
  u.coins += amt; ctx.store.save(); return u
}

export default {
  name: 'games', tags: ['Games'],
  onMessage: async (ctx) => {
    const s = getSession(ctx.chat); if (!s) return false
    const body = (ctx.body || '').trim(); if (!body) return false
    if (s.type === 'guess' && s.owner === ctx.sender && /^\d+$/.test(body)) {
      const g = Number(body); s.tries++
      if (g === s.answer) {
        const prize = Math.max(100, 600 - s.tries * 40); endSession(ctx.chat); await reward(ctx, ctx.sender, prize)
        await ctx.reply(`🎯 Correct! It was *${s.answer}* in ${s.tries} tries. +${prize} coins 🏆`)
      } else await ctx.reply(g < s.answer ? '🔼 Higher…' : '🔽 Lower…')
      return true
    }
    if (s.type === 'trivia' && s.owner === ctx.sender && /^[abcd]$/i.test(body)) {
      const pickIdx = 'abcd'.indexOf(body.toLowerCase())
      endSession(ctx.chat)
      if (s.opts[pickIdx] === s.answer) { await reward(ctx, ctx.sender, 300); await ctx.reply(`✅ Correct! *${s.answer}*\n+300 coins 🏆`) }
      else await ctx.reply(`❌ Nope — the answer was *${s.answer}*.`)
      return true
    }
    if (s.type === 'hangman' && s.owner === ctx.sender && /^[a-z]$/.test(body.toLowerCase())) {
      const ch = body.toLowerCase()
      if (!s.guessed.includes(ch)) {
        s.guessed.push(ch)
        if (!s.word.includes(ch)) s.misses++
      }
      const shown = s.word.split('').map(c => (s.guessed.includes(c) ? c : '_')).join(' ')
      if (!shown.includes('_')) { endSession(ctx.chat); await reward(ctx, ctx.sender, 400); await ctx.reply(`🪜 You solved it: *${s.word.toUpperCase()}*!\n+400 coins 🏆`); return true }
      if (s.misses >= 6) { endSession(ctx.chat); await ctx.reply(`💀 Out of tries! The word was *${s.word.toUpperCase()}*.`); return true }
      await ctx.reply(`🪜 ${shown}\nMisses left: ${6 - s.misses} • Guessed: ${s.guessed.join(', ') || '—'}\nSend a letter a–z.`)
      return true
    }
    return false
  },
  commands: {
    rps: { aliases: ['rockpaperscissors'], desc: 'Rock paper scissors vs the bot: .rps rock', handler: async (ctx) => {
      const me = (ctx.text || '').toLowerCase().trim()
      if (!RPS[me]) return ctx.reply('Usage: .rps rock|paper|scissors')
      const bot = pick(Object.keys(RPS)); const w = rpsWinner(me, bot)
      let extra = ''
      if (w === 'a') { await reward(ctx, ctx.sender, 100); extra = '\n🎉 You win +100 coins!' }
      else if (w === 'b') extra = '\n🤖 I win! Try again.'
      else extra = '\n🤝 Draw!'
      await ctx.reply(`You: ${RPS[me]} ${me}\nBot: ${RPS[bot]} ${bot}${extra}`)
    } },
    guess: { aliases: ['guessnumber', 'guessthenumber'], desc: 'Guess the number 1–100 (reply with numbers)', handler: async (ctx) => {
      if (getSession(ctx.chat)) return ctx.reply('🎮 A game is already running in this chat. Finish it first!')
      startSession(ctx.chat, { type: 'guess', owner: ctx.sender, answer: randInt(1, 100), tries: 0, onExpire: '⏰ Guess game timed out! The number was hidden in the stars ✨' })
      await ctx.reply('🔢 I\'m thinking of a number *1–100*. Reply with your guess! Fewer tries = bigger prize.')
    } },
    trivia: { desc: 'Trivia quiz — reply with a, b, c or d', handler: async (ctx) => {
      if (getSession(ctx.chat)) return ctx.reply('🎮 A game is already running in this chat!')
      const t = pick(TRIVIA); const opts = shuffle(t.opts)
      startSession(ctx.chat, { type: 'trivia', owner: ctx.sender, answer: t.a, opts, onExpire: `⏰ Trivia timed out! Answer was *${t.a}*.` })
      await ctx.reply(`🧠 *Trivia*\n${t.q}\n` + opts.map((o, i) => `${'abcd'[i]}) ${o}`).join('\n') + `\n\nReply a/b/c/d — prize 300 coins!`)
    } },
    hangman: { aliases: ['hm'], desc: 'Hangman — then send single letters', handler: async (ctx) => {
      if (getSession(ctx.chat)) return ctx.reply('🎮 A game is already running in this chat!')
      const word = pick(WORDS)
      startSession(ctx.chat, { type: 'hangman', owner: ctx.sender, word, guessed: [], misses: 0, onExpire: `⏰ Hangman timed out! The word was *${word.toUpperCase()}*.` })
      await ctx.reply(`🪜 *Hangman* — ${word.length} letters\nMisses left: 6\nSend one letter at a time (a–z).`)
    } },
    tictactoe: { aliases: ['ttt'], desc: 'Play tic-tac-toe vs bot: .ttt <1-9>', handler: async (ctx) => {
      let s = getSession(ctx.chat)
      if (!s || s.type !== 'ttt') {
        if (s) return ctx.reply('🎮 Another game is running here.')
        s = startSession(ctx.chat, { type: 'ttt', owner: ctx.sender, board: Array(9).fill(null), onExpire: '⏰ Tic-tac-toe timed out.' })
        await ctx.reply(`❌⭕ *Tic-Tac-Toe* — you are X, I am O.\n${renderTtt(s.board)}\nPlay: .ttt <1-9>`)
        return
      }
      if (s.owner !== ctx.sender) return ctx.reply('That game belongs to someone else.')
      const pos = parseInt(ctx.text, 10) - 1
      if (!(pos >= 0 && pos < 9) || s.board[pos]) return ctx.reply('Pick an empty square 1–9.')
      s.board[pos] = 'X'
      let w = tttWinner(s.board)
      if (!w) { const bm = botMove(s.board); if (bm >= 0) s.board[bm] = 'O'; w = tttWinner(s.board) }
      const done = w || s.board.every(Boolean)
      if (done) {
        endSession(ctx.chat)
        if (w === 'X') { await reward(ctx, ctx.sender, 250); return ctx.reply(`${renderTtt(s.board)}\n🎉 You win! +250 coins`) }
        if (w === 'O') return ctx.reply(`${renderTtt(s.board)}\n🤖 I win this time!`)
        return ctx.reply(`${renderTtt(s.board)}\n🤝 Draw! +50 coins consolation.`)
      }
      await ctx.reply(`${renderTtt(s.board)}\nYour move: .ttt <1-9>`)
    } },
    blackjack: { aliases: ['bj'], desc: 'Blackjack vs dealer: .blackjack <bet> (then .hit / .stand)', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const bet = parseInt(ctx.text, 10)
      if (getSession(ctx.chat)) return ctx.reply('🎮 A game is already running here.')
      if (!bet || bet < 10 || bet > 2000) return ctx.reply('Usage: .blackjack <bet 10–2000>')
      if (u.coins < bet) return ctx.reply(`🪙 You need ${bet} coins.`)
      u.coins -= bet; ctx.store.save()
      const deck = newDeck(); const p = [deck.pop(), deck.pop()]; const d = [deck.pop(), deck.pop()]
      const s = startSession(ctx.chat, { type: 'blackjack', owner: ctx.sender, deck, player: p, dealer: d, bet, onExpire: '⏰ Blackjack timed out — bet lost.' })
      if (!s) { u.coins += bet; ctx.store.save(); return ctx.reply('🎮 A game is already running here.') }
      await ctx.reply(`🃏 *Blackjack*\nYou: ${p.map(cardLabel).join(' ')} = ${handValue(p)}\nDealer: ${cardLabel(d[0])} + 🂠\n\n.hit or .stand (bet ${bet})`)
    } },
    hit: { desc: 'Blackjack: take another card', handler: async (ctx) => bjAction(ctx, true) },
    stand: { desc: 'Blackjack: stand', handler: async (ctx) => bjAction(ctx, false) },
    coinflip: { aliases: ['cf'], desc: 'Coin flip for coins: .coinflip heads <bet>', handler: async (ctx) => {
      const [side, betRaw] = (ctx.text || '').split(/\s+/)
      const bet = parseInt(betRaw, 10); const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      if (!['heads', 'tails'].includes((side || '').toLowerCase()) || !bet || bet < 10 || bet > 2000) return ctx.reply('Usage: .coinflip heads|tails <bet 10–2000>')
      if (u.coins < bet) return ctx.reply(`🪙 You need ${bet} coins.`)
      const result = Math.random() < 0.5 ? 'heads' : 'tails'
      const win = side.toLowerCase() === result
      u.coins += win ? bet : -bet; ctx.store.save()
      await ctx.reply(`🪙 It landed on *${result}* — ${win ? `🎉 You won ${bet} coins!` : `😢 You lost ${bet} coins.`}`)
    } },
  },
}

async function bjAction(ctx, hit) {
  const s = getSession(ctx.chat)
  if (!s || s.type !== 'blackjack' || s.owner !== ctx.sender) return ctx.reply('🃏 No blackjack round for you. Start one: .blackjack <bet>')
  const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
  if (hit) {
    s.player.push(s.deck.pop())
    const v = handValue(s.player)
    if (v > 21) { endSession(ctx.chat); ctx.store.save(); return ctx.reply(`🃏 You: ${s.player.map(cardLabel).join(' ')} = ${v}\n💥 Bust! Lost ${s.bet} coins.`) }
    if (v === 21) return finishBj(ctx, s, u)
    return ctx.reply(`🃏 You: ${s.player.map(cardLabel).join(' ')} = ${v}\nDealer shows: ${cardLabel(s.dealer[0])}\n.hit or .stand`)
  }
  return finishBj(ctx, s, u)
}
async function finishBj(ctx, s, u) {
  while (handValue(s.dealer) < 17) s.dealer.push(s.deck.pop())
  const pv = handValue(s.player); const dv = handValue(s.dealer)
  let payout = 0; let note = ''
  if (dv > 21 || pv > dv) { payout = s.bet * 2; note = `🎉 You win ${s.bet} coins profit!` }
  else if (pv === dv) { payout = s.bet; note = '🤝 Push — bet returned.' }
  else note = `😢 Dealer wins. Lost ${s.bet} coins.`
  u.coins += payout; endSession(ctx.chat); ctx.store.save()
  await ctx.reply(`🃏 You: ${s.player.map(cardLabel).join(' ')} = ${pv}\nDealer: ${s.dealer.map(cardLabel).join(' ')} = ${dv}\n${note}`)
}
