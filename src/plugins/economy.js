// Economy — coins, daily streaks, work/crime/rob, shop & inventory, leaderboard.
import { pick, randInt, dateKey, mention, fmtDuration } from '../core/utils.js'
import { spinSlots } from '../lib/games.js'

const SHOP = [
  { id: 'potion', name: '⚗️ XP Potion', price: 300, desc: '+250 XP when used (.use potion)' },
  { id: 'shield', name: '🛡️ Rob Shield', price: 500, desc: 'Blocks one rob against you (24h)' },
  { id: 'lucky', name: '🍀 Lucky Charm', price: 750, desc: 'Doubles your next daily (48h)' },
  { id: 'ticket', name: '🎟️ Lottery Ticket', price: 100, desc: 'Instant lottery: mostly nothing, rarely jackpot (.use ticket)' },
  { id: 'vipcrate', name: '💎 VIP Crate', price: 2000, desc: 'Random 1200–4000 coins jackpot crate (.use vipcrate)' },
]
export { SHOP }

export default {
  name: 'economy', tags: ['Economy'],
  commands: {
    balance: { aliases: ['bal', 'coins', 'wallet'], desc: 'Your coin balance', handler: async (ctx) => {
      const t = ctx.targetJid() || ctx.sender
      const u = ctx.store.ensureUser(t === ctx.sender ? ctx.sender : t, '')
      await ctx.reply(`🪙 ${t === ctx.sender ? 'You have' : `${mention(t)} has`} *${u.coins}* coins.`)
    } },
    daily: { desc: 'Claim daily coins (streak bonus!)', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const today = dateKey(); const y = dateKey(new Date(Date.now() - 86400e3))
      if (u.lastDaily === today) return ctx.reply(`🪙 Already claimed today. Come back tomorrow! Streak: ${u.dailyStreak} day(s).`)
      u.dailyStreak = u.lastDaily === y ? (u.dailyStreak || 0) + 1 : 1
      u.lastDaily = today
      let amt = 500 + Math.min(100 * (u.dailyStreak - 1), 1000)
      const lucky = u.luckyUntil > Date.now()
      if (lucky) { amt *= 2; u.luckyUntil = 0 }
      u.coins += amt; ctx.store.save()
      await ctx.reply(`🪙 +${amt} coins! ${lucky ? '🍀 Lucky Charm doubled it! ' : ''}🔥 Daily streak: ${u.dailyStreak} day(s).`)
    } },
    work: { desc: 'Work for coins (1m cooldown)', cooldown: 60, handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const jobs = [
        ['fixed a bug for a startup', 180], ['delivered food in the rain', 150], ['taught kids to code', 220],
        ['streamed games to 40 viewers', 260], ['sold lemonade to a marathon', 140], ['edited videos all night', 300],
      ]
      const [job, base] = pick(jobs); const amt = base + randInt(0, 120)
      u.coins += amt; u.lastWork = Date.now(); ctx.store.save()
      await ctx.reply(`💼 You ${job} and earned *${amt} coins*.`)
    } },
    crime: { desc: 'Risky illegal money (2m cooldown)', cooldown: 120, handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      if (Math.random() < 0.45) {
        const fine = Math.min(randInt(100, 400), u.coins)
        u.coins -= fine; ctx.store.save()
        return ctx.reply(`🚓 Caught! You paid a *${fine} coin* fine. Crime doesn't pay… usually.`)
      }
      const amt = randInt(250, 800); u.coins += amt; ctx.store.save()
      await ctx.reply(`🥷 Clean getaway! +*${amt} coins*. (Don't tell anyone.)`)
    } },
    rob: { desc: 'Steal coins from someone: .rob @user', cooldown: 120, handler: async (ctx) => {
      const target = ctx.targetJid()
      if (!target || target === ctx.sender) return ctx.reply('Usage: .rob @user (or reply to their message)')
      const me = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const vic = ctx.store.ensureUser(target, '')
      if (vic.shieldUntil > Date.now()) { vic.shieldUntil = 0; ctx.store.save(); return ctx.reply(`🛡️ ${mention(target)}'s shield blocked your rob!`) }
      if (vic.coins < 50) return ctx.reply('😅 They\'re too broke to rob.')
      if (Math.random() < 0.5) {
        const amt = Math.max(50, Math.floor(vic.coins * randInt(10, 30) / 100))
        vic.coins -= amt; me.coins += amt * 0.9 | 0; ctx.store.save()
        return ctx.reply(`🥷 Robbed ${mention(target)} for *${amt} coins*! (10% dropped on the way)`)
      }
      const fine = Math.min(150, me.coins); me.coins -= fine; ctx.store.save()
      await ctx.reply(`🚨 Busted trying to rob ${mention(target)}! Fine: ${fine} coins.`)
    } },
    pay: { desc: 'Pay someone: .pay @user <amount>', handler: async (ctx) => {
      const target = ctx.targetJid(); const amt = parseInt((ctx.args.find(a => /^\d+$/.test(a)) || ''), 10)
      if (!target || target === ctx.sender || !amt || amt <= 0) return ctx.reply('Usage: .pay @user <amount>')
      const me = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      if (me.coins < amt) return ctx.reply(`🪙 You only have ${me.coins} coins.`)
      const vic = ctx.store.ensureUser(target, '')
      me.coins -= amt; vic.coins += amt; ctx.store.save()
      await ctx.reply(`💸 Paid *${amt} coins* to ${mention(target)}.`)
    } },
    shop: { desc: 'Browse the shop', handler: async (ctx) => ctx.reply('🛒 *NOVA Shop*\n' + SHOP.map(s => `\n${s.name} — *${s.price} coins* (${s.id})\n  ${s.desc}`).join('\n') + '\n\nBuy: .buy <id>') },
    buy: { desc: 'Buy an item: .buy potion', handler: async (ctx) => {
      const item = SHOP.find(s => s.id === (ctx.text || '').trim())
      if (!item) return ctx.reply('Usage: .buy <item> — see .shop')
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      if (u.coins < item.price) return ctx.reply(`🪙 Need ${item.price} coins, you have ${u.coins}.`)
      u.coins -= item.price; u.inventory.push(item.id); ctx.store.save()
      await ctx.reply(`✅ Bought ${item.name}! Use it with .use ${item.id}`)
    } },
    inventory: { aliases: ['inv', 'items'], desc: 'Your inventory', handler: async (ctx) => {
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const counts = {}
      for (const id of u.inventory) counts[id] = (counts[id] || 0) + 1
      const lines = Object.entries(counts).map(([id, n]) => { const s = SHOP.find(x => x.id === id); return `• ${s ? s.name : id} ×${n} — .use ${id}` })
      await ctx.reply(lines.length ? `🎒 *Inventory*\n${lines.join('\n')}` : '🎒 Empty. Visit .shop')
    } },
    use: { desc: 'Use an item: .use potion', handler: async (ctx) => {
      const id = (ctx.text || '').trim()
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      const i = u.inventory.indexOf(id)
      if (i < 0) return ctx.reply('You don\'t have that item. See .inv')
      u.inventory.splice(i, 1)
      let msg = ''
      if (id === 'potion') { const r = ctx.store.addXp(u, 250); msg = `⚗️ +250 XP${r.leveled ? ` — 🎉 now level ${r.level}!` : ''}` }
      else if (id === 'shield') { u.shieldUntil = Date.now() + 86400e3; msg = `🛡️ Shield active for 24h.` }
      else if (id === 'lucky') { u.luckyUntil = Date.now() + 172800e3; msg = `🍀 Lucky charm active for 48h — next daily doubled.` }
      else if (id === 'ticket') { const roll = Math.random(); const prize = roll > 0.99 ? 5000 : roll > 0.9 ? 500 : roll > 0.6 ? 120 : 0; u.coins += prize; msg = prize ? `🎟️ You scratched a winner: +${prize} coins!` : '🎟️ Blank ticket. Better luck next time.' }
      else if (id === 'vipcrate') { const amt = randInt(1200, 4000); u.coins += amt; msg = `💎 Crate opened: +${amt} coins!` }
      else u.coins += 50, msg = 'Used!'
      ctx.store.save()
      await ctx.reply(msg)
    } },
    slots: { desc: 'Slot machine: .slots <bet>', cooldown: 3, handler: async (ctx) => {
      const bet = parseInt(ctx.text, 10)
      const u = ctx.store.ensureUser(ctx.sender, ctx.pushName)
      if (!bet || bet < 10 || bet > 5000) return ctx.reply('Usage: .slots <bet 10–5000>')
      if (u.coins < bet) return ctx.reply(`🪙 You need ${bet} coins (you have ${u.coins}).`)
      const { reel, mult } = spinSlots()
      u.coins -= bet; const win = bet * mult; u.coins += win; ctx.store.save()
      await ctx.reply(`🎰 ${reel.join(' ')} ${mult ? `\n🎉 You won *${win} coins* (×${mult})!` : `\n😢 No match. Lost ${bet} coins.`}`)
    } },
    leaderboard: { aliases: ['lb', 'top'], desc: 'Richest users', handler: async (ctx) => {
      const top = Object.values(ctx.store.data.users).sort((a, b) => b.coins - a.coins).slice(0, 10)
      if (!top.length) return ctx.reply('No users yet.')
      await ctx.reply('🏆 *Coin Leaderboard*\n' + top.map((u, i) => `${i + 1}. ${mention(u.jid)} — ${u.coins} 🪙 (Lv${u.level || 1})`).join('\n'))
    } },
  },
}
