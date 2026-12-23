// MindChain AI — provider chain (Groq → Gemini → OpenAI-compatible) with a
// built-in offline brain so .ai always answers, key or no key.
import { calc, pick } from '../core/utils.js'

async function postJson(url, body, headers = {}, timeout = 30000) {
  const res = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function viaGroq(cfg, messages) {
  const j = await postJson('https://api.groq.com/openai/v1/chat/completions', { model: cfg.groqModel, messages, temperature: 0.7 }, { authorization: `Bearer ${cfg.groqKey}` })
  return j.choices?.[0]?.message?.content
}
async function viaGemini(cfg, messages) {
  const system = messages.find(m => m.role === 'system')?.content || ''
  const contents = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
  const j = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent?key=${cfg.geminiKey}`,
    { systemInstruction: { parts: [{ text: system }] }, contents })
  return j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('')
}
async function viaOpenAI(cfg, messages) {
  const j = await postJson(`${cfg.openaiBase}/chat/completions`, { model: cfg.openaiModel, messages, temperature: 0.7 }, { authorization: `Bearer ${cfg.openaiKey}` })
  return j.choices?.[0]?.message?.content
}

const JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'I told my computer I needed a break — now it will not stop sending me KitKat ads.',
  'Why did the WhatsApp bot go to therapy? Too many unresolved messages.',
]
export function offlineBrain(prompt, name = '') {
  const p = String(prompt || '').toLowerCase().trim()
  const who = name ? ` ${name}` : ''
  if (/\b(hi|hello|hey|namaste|hola)\b/.test(p) && p.length < 30) return pick([`Hey${who}! 👋 I'm NOVA. Try .ai <question> for a real AI brain, or .menu to see what I can do.`, `Hello${who}! ⚡ Ask me to calculate, tell a joke, or add an AI key (GROQ_API_KEY) for full chat.`])
  if (/who are you|your name/.test(p)) return `I'm NOVA MD ⚡ — a modular WhatsApp bot built from scratch. Economy, games, AI, downloaders, converters, group shields and more. Type .menu!`
  if (/what (time|date)|current time/.test(p)) return `🕒 Server time right now: ${new Date().toLocaleString()}`
  if (/joke/.test(p)) return pick(JOKES)
  const math = p.replace(/^(what is|calculate|calc|solve|compute)\s+/, '').replace(/\?$/, '')
  if (/^[\d\s+\-*/%^().]+$/.test(math) && /\d/.test(math) && /[+\-*/^%]/.test(math)) {
    try { return `🧮 ${math} = ${calc(math)}` } catch {}
  }
  if (/thank/.test(p)) return `Anytime${who}! 😊`
  if (/bye|good ?night/.test(p)) return `Goodbye${who}! 👋 Come back anytime — I'm always online (well, almost).`
  if (/help/.test(p)) return `I can chat with a real AI brain once the owner adds a free Groq/Gemini key (GROQ_API_KEY / GEMINI_API_KEY). Until then I handle greetings, jokes, time and maths — and every other NOVA system (.menu) works fully.`
  return `I'm in offline-brain mode${who} — I understood: “${prompt}”. Add a free AI key in .env (GROQ_API_KEY) and I'll answer anything properly. Meanwhile: .joke, .calc 12*8, .weather Delhi all work right now.`
}

export async function askAI({ store, config, userJid, prompt, pushName = '', history: givenHistory = null }) {
  const cfg = config.ai
  // API callers may omit userJid and pass ephemeral history instead — nothing is persisted then.
  const user = userJid ? store.ensureUser(userJid, pushName) : { aiHistory: Array.isArray(givenHistory) ? givenHistory : [] }
  const botName = store.data.settings.botName || config.botName
  const system = `You are ${botName}, a quick, friendly WhatsApp assistant. Answer concisely in plain text (no markdown tables). Today is ${new Date().toISOString().slice(0, 10)}.`
  const history = (user.aiHistory || []).slice(-config.limits.aiHistoryTurns * 2)
  const messages = [{ role: 'system', content: system }, ...history, { role: 'user', content: prompt }]

  const chain = []
  if (cfg.groqKey) chain.push(() => viaGroq(cfg, messages))
  if (cfg.geminiKey) chain.push(() => viaGemini(cfg, messages))
  if (cfg.openaiKey) chain.push(() => viaOpenAI(cfg, messages))

  let answer = null; let provider = 'offline'
  for (const fn of chain) {
    try { answer = await fn(); if (answer) { provider = 'ai'; break } } catch (e) { console.error('[ai] provider failed:', e.message) }
  }
  if (!answer) answer = offlineBrain(prompt, pushName.split(' ')[0])

  user.aiHistory = [...history, { role: 'user', content: prompt }, { role: 'assistant', content: answer }].slice(-config.limits.aiHistoryTurns * 2)
  if (userJid) store.save()
  return { answer, provider, history: user.aiHistory }
}
