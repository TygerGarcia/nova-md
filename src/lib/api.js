// No-key public APIs (weather, wiki, currency, translate, pics) — all optional,
// every caller handles failure with a friendly message.
import { fetchJson, fetchBuffer, truncate } from '../core/utils.js'

export async function weather(city) {
  const geo = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`)
  const place = geo.results?.[0]
  if (!place) throw new Error(`Couldn't find "${city}". Check the spelling.`)
  const f = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3`)
  const c = f.current || {}
  const d = f.daily || {}
  const hi = d.temperature_2m_max?.[0], lo = d.temperature_2m_min?.[0]
  return `🌤️ *${place.name}, ${place.country || ''}*\n🌡️ Now: ${c.temperature_2m}°C (humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h)\n📈 Today: ${lo}°C – ${hi}°C`
}

export async function wikiSummary(query) {
  const s = await fetchJson(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&namespace=0&format=json`)
  const title = s[1]?.[0]
  if (!title) throw new Error(`Nothing on Wikipedia for "${query}"`)
  const j = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
  const thumb = j.thumbnail?.source
  const text = `📚 *${j.title}*\n${truncate(j.extract || '', 1200)}${j.content_urls?.desktop?.page ? `\n\n${j.content_urls.desktop.page}` : ''}`
  return { text, thumb }
}

export async function convertCurrency(amount, from, to) {
  const j = await fetchJson(`https://open.er-api.com/v6/latest/${encodeURIComponent(from.toUpperCase())}`)
  const rate = j.rates?.[to.toUpperCase()]
  if (!rate) throw new Error(`Unknown currency code: ${to}`)
  return `${amount} ${from.toUpperCase()} = *${(amount * rate).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${to.toUpperCase()}* (1 ${from.toUpperCase()} = ${rate} ${to.toUpperCase()})`
}

export async function translateText(text, to = 'en') {
  const j = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 450))}&langpair=auto|${encodeURIComponent(to)}`)
  const out = j.responseData?.translatedText
  if (!out) throw new Error('Translation returned nothing')
  return out
}

export async function shortUrl(url) {
  const res = await fetch(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(15000) })
  const t = (await res.text()).trim()
  if (!res.ok || !t.startsWith('http')) throw new Error('Shortener refused that URL')
  return t
}

export async function catPic() { const j = await fetchJson('https://api.thecatapi.com/v1/images/search'); return j[0]?.url }
export async function dogPic() { const j = await fetchJson('https://dog.ceo/api/breeds/image/random'); return j.message }
export async function waifuPic(kind = 'waifu') {
  const j = await fetchJson(`https://api.waifu.pics/sfw/${kind === 'neko' ? 'neko' : 'waifu'}`)
  return j.url
}
export async function randomMeme() {
  const j = await fetchJson('https://meme-api.com/gimme')
  return j.url ? { url: j.url, title: j.title || '' } : null
}

export async function commonsImages(query, limit = 3) {
  const u = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}&gsrnamespace=6&gsrlimit=${limit}&prop=imageinfo&iiprop=url|size&iiurlwidth=900&format=json`
  const j = await fetchJson(u, { headers: { 'api-user-agent': 'nova-md/1.0 (whatsapp bot)' } })
  const pages = Object.values(j.query?.pages || {})
  return pages.filter(p => p.imageinfo?.[0]?.thumburl).map(p => ({ url: p.imageinfo[0].thumburl, title: p.title?.replace(/^File:/, '') || '' }))
}

export async function sendUrlPicture(ctx, url, caption = '') {
  const buf = await fetchBuffer(url)
  return ctx.sendImage(buf, caption)
}
