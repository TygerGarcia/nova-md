// Forge — ffmpeg media conversion via execFile (never a shell string).
import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'

const TMP = path.join(os.tmpdir(), 'nova-md')
fs.mkdirSync(TMP, { recursive: true })
const tmpPath = (ext) => path.join(TMP, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`)

function run(bin, args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${bin} failed: ${(stderr || err.message).slice(-600)}`))
      resolve({ stdout, stderr })
    })
  })
}
const ffmpeg = (args, timeout) => run('ffmpeg', ['-y', ...args], timeout)

async function withTmp(buffer, ext, fn) {
  const input = tmpPath(ext)
  await fs.promises.writeFile(input, buffer)
  try { return await fn(input) } finally { fs.promises.unlink(input).catch(() => {}) }
}

export async function bufferToSticker(buffer, { isVideo = false } = {}) {
  return withTmp(buffer, isVideo ? 'mp4' : 'jpg', async (input) => {
    const out = tmpPath('webp')
    const base = 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba'
    const attempts = isVideo
      ? [
          ['-i', input, '-t', '8', '-vf', `${base.replace('format=rgba', 'fps=12,format=rgba')}`, '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '60', '-loop', '0', '-preset', 'picture', '-an', out],
          ['-i', input, '-t', '8', '-vf', base, '-c:v', 'libwebp', '-frames:v', '1', '-q:v', '60', '-an', out],
        ]
      : [
          ['-i', input, '-vf', base, '-c:v', 'libwebp', '-frames:v', '1', '-q:v', '60', '-preset', 'picture', '-an', out],
          ['-i', input, '-vf', base, '-c:v', 'libwebp', '-frames:v', '1', out],
        ]
    // ffmpeg can exit 0 with an empty file (e.g. fps filter eating a still frame) — verify size.
    let lastErr = null
    for (const args of attempts) {
      try {
        await ffmpeg(args)
        const st = await fs.promises.stat(out).catch(() => null)
        if (st && st.size > 100) {
          const buf = await fs.promises.readFile(out)
          if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') { fs.promises.unlink(out).catch(() => {}); return buf }
        }
        lastErr = new Error('ffmpeg produced an empty sticker')
      } catch (e) { lastErr = e }
    }
    fs.promises.unlink(out).catch(() => {})
    throw lastErr || new Error('Sticker conversion failed')
  })
}

const AUDIO_FX = {
  bass: 'bass=g=18', treble: 'treble=g=10', nightcore: 'asetrate=44100*1.25,aresample=44100,atempo=1.0',
  vaporwave: 'asetrate=44100*0.8,aresample=44100', reverse: 'areverse', robot: 'vibrato=f=6:d=0.6',
  echo: 'aecho=0.8:0.88:60:0.4', slow: 'atempo=0.8', speed: 'atempo=1.3', deep: 'asetrate=44100*0.7,aresample=44100',
}
export const audioFxNames = Object.keys(AUDIO_FX)

export async function audioEffect(buffer, fx) {
  const filter = AUDIO_FX[fx]; if (!filter) throw new Error(`Unknown effect. Try: ${Object.keys(AUDIO_FX).join(', ')}`)
  return withTmp(buffer, 'ogg', async (input) => {
    const out = tmpPath('ogg')
    await ffmpeg(['-i', input, '-af', fx === 'reverse' ? 'areverse' : filter, '-c:a', 'libopus', out])
    const buf = await fs.promises.readFile(out); fs.promises.unlink(out).catch(() => {}); return buf
  })
}
export async function toMp3(buffer) {
  return withTmp(buffer, 'ogg', async (input) => {
    const out = tmpPath('mp3')
    await ffmpeg(['-i', input, '-c:a', 'libmp3lame', '-q:a', '4', out])
    const buf = await fs.promises.readFile(out); fs.promises.unlink(out).catch(() => {}); return buf
  })
}
const IMG_FILTERS = {
  grayscale: 'hue=s=0', invert: 'negate', sepia: 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:0',
  blur: 'boxblur=5:1', sharpen: 'unsharp=5:5:1.0', bright: 'eq=brightness=0.15:saturation=1.3', dark: 'eq=brightness=-0.2:contrast=1.2', pixel: 'scale=64:64,scale=512:512:flags=neighbor',
}
export const imageFilterNames = Object.keys(IMG_FILTERS)
export async function imageFilter(buffer, name) {
  const f = IMG_FILTERS[name]; if (!f) throw new Error(`Unknown filter. Try: ${Object.keys(IMG_FILTERS).join(', ')}`)
  return withTmp(buffer, 'jpg', async (input) => {
    const out = tmpPath('jpg')
    await ffmpeg(['-i', input, '-vf', f, out])
    const buf = await fs.promises.readFile(out); fs.promises.unlink(out).catch(() => {}); return buf
  })
}
export async function textToImage(text) {
  const clean = String(text || 'NOVA MD').replace(/[':\n]/g, ' ').slice(0, 60)
  const out = tmpPath('png')
  // Gradient-ish solid background + centred text. Font falls back to ffmpeg default.
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x1a1033:s=1024x512', '-vf', `drawtext=text='${clean}':fontcolor=white:fontsize=64:x=(w-text_w)/2:y=(h-text_h)/2`, '-frames:v', '1', out])
  const buf = await fs.promises.readFile(out); fs.promises.unlink(out).catch(() => {}); return buf
}
export async function menuBanner(title, subtitle = '') {
  const clean = (s) => String(s || '').replace(/[':\n\\]/g, ' ').slice(0, 40)
  const out = tmpPath('png')
  const sub = subtitle ? `,drawtext=text='${clean(subtitle)}':fontcolor=0xcfd8ff:fontsize=34:x=(w-text_w)/2:y=(h/2+70)` : ''
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x1a1033:s=1280x640', '-vf',
    `drawtext=text='${clean(title)}':fontcolor=white:fontsize=92:x=(w-text_w)/2:y=(h/2-90)${sub}`, '-frames:v', '1', out])
  const buf = await fs.promises.readFile(out); fs.promises.unlink(out).catch(() => {}); return buf
}
export async function probeOk() {
  try { await run('ffmpeg', ['-version'], 10000); return true } catch { return false }
}
