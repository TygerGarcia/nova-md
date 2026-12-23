// yt-dlp downloader — execFile with an argv array (URLs can never inject shell commands).
import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'

const TMP = path.join(os.tmpdir(), 'nova-md-dl')
fs.mkdirSync(TMP, { recursive: true })
let ytOk = null
export async function hasYtDlp() {
  if (ytOk !== null) return ytOk
  ytOk = await new Promise(res => execFile('yt-dlp', ['--version'], { timeout: 15000 }, (e) => res(!e)))
  return ytOk
}
function runYt(args, timeoutMs = 240000) {
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`yt-dlp failed: ${(stderr || err.message).split('\n').filter(Boolean).slice(-3).join(' ') || err.message}`))
      resolve(stdout)
    })
  })
}
const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim())

export async function ytSearch(query, limit = 5) {
  if (!(await hasYtDlp())) throw new Error('yt-dlp is not installed on this server')
  const out = await runYt(['-j', '--flat-playlist', '--no-warnings', `ytsearch${limit}:${query}`], 90000)
  return out.split('\n').filter(Boolean).map(line => {
    try { const j = JSON.parse(line); return { title: j.title || 'Untitled', url: j.url || (j.id ? `https://www.youtube.com/watch?v=${j.id}` : ''), duration: j.duration || 0, views: j.view_count || 0, channel: j.channel || j.uploader || '' } }
    catch { return null }
  }).filter(x => x?.url)
}

export async function downloadYt(input, { audio = false, maxMB = 64, timeoutSec = 240 } = {}) {
  if (!(await hasYtDlp())) throw new Error('yt-dlp is not installed on this server (apt install yt-dlp)')
  let url = input.trim()
  if (!isUrl(url)) { const r = await ytSearch(url, 1); if (!r[0]) throw new Error('Nothing found for that search'); url = r[0].url }
  const base = path.join(TMP, `dl-${crypto.randomUUID().slice(0, 8)}`)
  const fmt = audio ? 'bestaudio/best' : 'best[height<=720]+bestaudio/best[height<=720]/best'
  const args = ['--no-playlist', '--no-warnings', '-f', fmt, '--max-filesize', `${maxMB}M`, '-o', `${base}.%(ext)s`]
  if (audio) args.push('--extract-audio', '--audio-format', 'mp3', '--audio-quality', '0')
  else args.push('--merge-output-format', 'mp4')
  args.push(url)
  try {
    await runYt(args, timeoutSec * 1000)
    const files = (await fs.promises.readdir(TMP)).filter(f => f.startsWith(path.basename(base)))
    if (!files.length) throw new Error('Download produced no file (private/region-locked?)')
    const filePath = path.join(TMP, files[0])
    const stat = await fs.promises.stat(filePath)
    if (stat.size > maxMB * 1024 * 1024) throw new Error(`File is ${Math.round(stat.size / 1048576)}MB — over the ${maxMB}MB limit`)
    const buffer = await fs.promises.readFile(filePath)
    return { buffer, fileName: files[0].replace(/^dl-[a-z0-9]+-?/, '') || path.basename(filePath), ext: path.extname(filePath).slice(1), url }
  } finally {
    const files = await fs.promises.readdir(TMP).catch(() => [])
    for (const f of files.filter(x => x.startsWith(path.basename(base)))) fs.promises.unlink(path.join(TMP, f)).catch(() => {})
  }
}
export { isUrl }
