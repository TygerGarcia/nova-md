// Arena — game sessions (one active game per chat) + pure game maths.
import { shuffle } from '../core/utils.js'

export const sessions = new Map() // chatJid -> session
const TTL = 3 * 60 * 1000

export function startSession(chatJid, session) {
  if (sessions.has(chatJid)) return null
  sessions.set(chatJid, { ...session, chatJid, expiresAt: Date.now() + TTL })
  return sessions.get(chatJid)
}
export function getSession(chatJid) {
  const s = sessions.get(chatJid)
  if (s && s.expiresAt < Date.now()) { sessions.delete(chatJid); return null }
  return s || null
}
export function endSession(chatJid) { sessions.delete(chatJid) }
export async function sweepSessions(sock) {
  const now = Date.now()
  for (const [chat, s] of sessions) {
    if (s.expiresAt < now) {
      sessions.delete(chat)
      if (sock && s.onExpire) { try { await sock.sendMessage(chat, { text: s.onExpire }) } catch {} }
    }
  }
}

// --- pure helpers (rng injectable for tests) ---
export function spinSlots(rng = Math.random) {
  const symbols = ['🍒', '🍋', '🍊', '⭐', '💎', '7️⃣']
  const reel = [0, 1, 2].map(() => symbols[Math.floor(rng() * symbols.length)])
  let mult = 0
  if (reel[0] === reel[1] && reel[1] === reel[2]) mult = reel[0] === '7️⃣' ? 25 : reel[0] === '💎' ? 15 : 8
  else if (reel[0] === reel[1] || reel[1] === reel[2] || reel[0] === reel[2]) mult = 2
  return { reel, mult }
}
export function newDeck(rng = Math.random) {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
  const suits = ['♠', '♥', '♦', '♣']
  const deck = suits.flatMap(s => ranks.map(r => ({ rank: r, suit: s })))
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1));[deck[i], deck[j]] = [deck[j], deck[i]] }
  return deck
}
export const cardLabel = (c) => `${c.rank}${c.suit}`
export function handValue(hand) {
  let v = 0; let aces = 0
  for (const c of hand) {
    if (c.rank === 'A') { aces++; v += 11 }
    else if (['K', 'Q', 'J'].includes(c.rank)) v += 10
    else v += Number(c.rank)
  }
  while (v > 21 && aces > 0) { v -= 10; aces-- }
  return v
}
export function rpsWinner(a, b) {
  if (a === b) return 'draw'
  const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' }
  return beats[a] === b ? 'a' : 'b'
}
export function tttWinner(b) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]
  for (const [a, c, d] of lines) if (b[a] && b[a] === b[c] && b[c] === b[d]) return b[a]
  return b.every(Boolean) ? 'draw' : null
}
export function botMove(board) {
  // win if possible, block if needed, else centre/corner/random
  const winFor = (p) => { for (let i = 0; i < 9; i++) { if (!board[i]) { board[i] = p; const w = tttWinner(board); board[i] = null; if (w) return i } } return -1 }
  let m = winFor('O'); if (m >= 0) return m
  m = winFor('X'); if (m >= 0) return m
  if (!board[4]) return 4
  const open = board.map((v, i) => v ? -1 : i).filter(i => i >= 0)
  return open.length ? open[Math.floor(Math.random() * open.length)] : -1
}
export { shuffle }
