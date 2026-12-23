// yt-dlp downloader — no system binary required on Node-only hosts.
// Resolution order: $YTDLP_PATH → system `yt-dlp` on PATH → cached binary →
// automatic download from official GitHub releases (SHA-256 verified).
// Runs via execFile with an argv array (URLs can never inject shell commands).
import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'

const TMP = path.join(os.tmpdir(), 'nova-md-dl')
fs.mkdirSync(TMP, { recursive: true })

const RELEASE_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
export function ytDlpAssetName(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return 'yt-dlp.exe'
  if (platform === 'darwin') return 'yt-dlp_macos'
  if (platform === 'linux') return (arch === 'arm64' || arch === 'aarch64') ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'
  return null
}
export const ytDlpReleaseUrl = (asset) => `${RELEASE_BASE}/${asset}`
const binaryName = () => (process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
export function ytDlpCacheDir() {
  return process.env.YTDLP_CACHE_DIR || path.join(os.homedir() || os.tmpdir(), '.cache', 'nova-md')
}
const cachedBinaryPath = () => path.join(ytDlpCacheDir(), binaryName())

function getYtVersion(bin) {
  return new Promise(res => execFile(bin, ['--version'], { timeout: 15000 }, (e, stdout) => res(e ? null : (String(stdout || '').trim().split('\n')[0] || null))))
}
const tryVersion = async (bin) => !!(await getYtVersion(bin))
// Builds from 2025+ handle YouTube's current player/PO-token changes; older
// system builds (common on panels) get bot-checked, so we auto-upgrade those.
export function isFreshYtDlp(version) {
  const m = String(version || '').match(/^(\d{4})\.(\d{2})\.(\d{2})/)
  if (!m) return false
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) >= 20250101
}

async function sha256File(file) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function downloadBinary(dest) {
  const asset = ytDlpAssetName()
  if (!asset) throw new Error(`no yt-dlp build for ${process.platform}/${process.arch}`)
  await fs.promises.mkdir(path.dirname(dest), { recursive: true })
  const tmpDest = `${dest}.download-${crypto.randomUUID().slice(0, 8)}`
  console.log(`[yt-dlp] not found on this system — downloading ${asset} from GitHub releases…`)
  try {
    const res = await fetch(ytDlpReleaseUrl(asset), { signal: AbortSignal.timeout(300000) })
    if (!res.ok || !res.body) throw new Error(`download failed (HTTP ${res.status})`)
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpDest))
    // Verify against the release SHA2-256SUMS when available (non-fatal if unfetchable).
    try {
      const sumsRes = await fetch(ytDlpReleaseUrl('SHA2-256SUMS'), { signal: AbortSignal.timeout(30000) })
      if (sumsRes.ok) {
        const sums = await sumsRes.text()
        const line = sums.split('\n').find(l => l.trim().endsWith(asset))
        if (line) {
          const expected = line.trim().split(/\s+/)[0].toLowerCase()
          const actual = await sha256File(tmpDest)
          if (actual !== expected) throw new Error('SHA-256 mismatch — refusing to install')
        }
      }
    } catch (e) {
      if (/mismatch/i.test(e.message)) throw e
      console.error('[yt-dlp] checksum fetch skipped:', e.message)
    }
    if (process.platform !== 'win32') await fs.promises.chmod(tmpDest, 0o755)
    await fs.promises.rename(tmpDest, dest)
  } finally {
    fs.promises.unlink(tmpDest).catch(() => {})
  }
  if (!(await tryVersion(dest))) throw new Error('downloaded binary does not run on this system')
}

let binaryPromise = null
let resolvedBinary = null
export async function ensureYtDlp() {
  if (resolvedBinary) return resolvedBinary
  if (binaryPromise) return binaryPromise
  binaryPromise = (async () => {
    const cached = cachedBinaryPath()
    const envBin = process.env.YTDLP_PATH
    if (envBin && (await getYtVersion(envBin))) { resolvedBinary = envBin; return envBin }
    const sysVer = await getYtVersion('yt-dlp')
    if (sysVer && isFreshYtDlp(sysVer)) { resolvedBinary = 'yt-dlp'; return 'yt-dlp' }
    const cacheVer = await getYtVersion(cached)
    if (cacheVer && isFreshYtDlp(cacheVer)) { resolvedBinary = cached; return cached }
    // No fresh binary anywhere (e.g. old panel build): download the latest, fall back to whatever exists.
    try {
      await downloadBinary(cached)
      resolvedBinary = cached
      return cached
    } catch (e) {
      if (sysVer) { console.error('[yt-dlp] auto-upgrade download failed, falling back to system yt-dlp:', e.message); resolvedBinary = 'yt-dlp'; return 'yt-dlp' }
      if (cacheVer) { resolvedBinary = cached; return cached }
      throw new Error(`yt-dlp is not available and auto-download failed (${e.message}). Install yt-dlp, or set YTDLP_PATH to a yt-dlp binary.`)
    }
  })()
  try { return await binaryPromise } catch (e) { binaryPromise = null; throw e }
}
export async function hasYtDlp() {
  try { await ensureYtDlp(); return true } catch { return false }
}

export function youtubeCookiesArgs(env = process.env, exists = (f) => fs.existsSync(f)) {
  const file = env.YOUTUBE_COOKIES_FILE || env.YTDLP_COOKIES_FILE || env.YTDLP_COOKIES || ''
  if (!file) return []
  if (!exists(file)) throw new Error(`YOUTUBE_COOKIES_FILE is set to "${file}" but that file was not found. Upload an exported Netscape cookies.txt there, or unset the variable.`)
  return ['--cookies', file]
}
export function isYouTubeBotCheck(msg) {
  return /sign in to confirm|confirm you'?re not a bot|cookies are (needed|required)|this helps protect our community/i.test(String(msg || ''))
}
export function friendlyYtError(err, hasCookies) {
  const msg = err?.message || String(err)
  if (isYouTubeBotCheck(msg)) {
    return new Error(hasCookies
      ? 'YouTube is still blocking this server with a bot check even with cookies — they may be expired. Re-export a fresh cookies.txt from an incognito YouTube session, update YOUTUBE_COOKIES_FILE, and retry.'
      : 'YouTube blocked this server with a bot check (“sign in to confirm you\'re not a bot”) — common on hosting-panel IPs. Fix: export cookies.txt from your browser (incognito YouTube session), upload it to the bot folder, set YOUTUBE_COOKIES_FILE=cookies.txt in .env, then try again.')
  }
  return err
}
// On a bot check, retry through other player clients (android_vr/tv need no PO token).
const CLIENT_ATTEMPTS = [
  [],
  ['--extractor-args', 'youtube:player_client=android_vr'],
  ['--extractor-args', 'youtube:player_client=tv'],
  ['--extractor-args', 'youtube:player_client=android,ios'],
  ['--extractor-args', 'youtube:player_client=web_embedded'],
]

async function runYt(args, timeoutMs = 240000) {
  const bin = await ensureYtDlp()
  const cookieArgs = youtubeCookiesArgs()
  const head = args.slice(0, -1); const target = args[args.length - 1]
  const execOnce = (extra) => new Promise((resolve, reject) => {
    execFile(bin, [...cookieArgs, ...head, ...extra, target], { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const detail = (stderr || err.message).split('\n').filter(Boolean).slice(-3).join(' ')
        return reject(new Error(`yt-dlp failed: ${detail || err.message}`))
      }
      resolve(stdout)
    })
  })
  let lastErr
  for (let i = 0; i < CLIENT_ATTEMPTS.length; i++) {
    try { return await execOnce(CLIENT_ATTEMPTS[i]) }
    catch (e) {
      lastErr = e
      if (i === CLIENT_ATTEMPTS.length - 1 || !isYouTubeBotCheck(e.message)) break
      console.error(`[yt-dlp] YouTube bot check — retrying with player_client ${CLIENT_ATTEMPTS[i + 1][1]}`)
    }
  }
  throw friendlyYtError(lastErr, cookieArgs.length > 0)
}
const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim())

export async function ytSearch(query, limit = 5) {
  const out = await runYt(['-j', '--flat-playlist', '--no-warnings', `ytsearch${limit}:${query}`], 90000)
  return out.split('\n').filter(Boolean).map(line => {
    try { const j = JSON.parse(line); return { title: j.title || 'Untitled', url: j.url || (j.id ? `https://www.youtube.com/watch?v=${j.id}` : ''), duration: j.duration || 0, views: j.view_count || 0, channel: j.channel || j.uploader || '' } }
    catch { return null }
  }).filter(x => x?.url)
}

export async function downloadYt(input, { audio = false, maxMB = 64, timeoutSec = 240 } = {}) {
  let url = String(input || '').trim()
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
