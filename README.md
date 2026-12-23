# ⚡ NOVA MD — a brand-new, loaded WhatsApp bot

Built from scratch (Node.js + Baileys). Not a fork or reskin of any existing bot —
its own plugin router (**NovaCore**), persistent DB (**VaultDB**), economy, games
arena, AI brain, group shields, scheduler and dashboard.

**133 commands · 11 plugins · 11 categories** — and the menu is *generated* from
the live registry, so it can never show a command that doesn't exist.

## Quick start

```bash
cd nova-md
# (dependencies already installed in this folder; on a fresh machine:)
npm install --bin-links=false --ignore-scripts   # bin-links=false needed on SD-card storage

cp .env.example .env   # set OWNER_NUMBER=your number (country code, digits only)
node index.js          # scan the QR: WhatsApp → Settings → Linked devices → Link a device
```

Pairing-code instead of QR:

```bash
PAIR_NUMBER=919999999999 node index.js --pair
# or set PAIR_NUMBER in .env, then: node index.js
```

Then send `.menu` to the bot number. Useful test modes (no WhatsApp needed):

```bash
node index.js --dry-run              # load all plugins, print menu + self-check
node index.js --simulate ".ai hello" # run one command against a mock socket
npm test                             # 15 tests: pure logic + simulated commands + API
npm run api                          # custom API server only (no WhatsApp): :8791
```

Dashboard (local only): <http://127.0.0.1:8790> — status, top commands, plugin list.
Custom API (local only): <http://127.0.0.1:8791/api> — endpoint docs (see below).

## The menu (v1.1)

`.menu` is personalised (your level/coins/premium, date, uptime, mode) and has
three styles — set your default with `.menustyle classic|compact|detailed`:

| Command | Result |
|---|---|
| `.menu` | your saved style (classic by default) |
| `.menu compact` | dense names-only list |
| `.menu detailed` | every command with its description + flags |
| `.menu Games` | one category page, detailed |
| `.help ping` | command card: aliases, flags (OWNER/GROUP/PREMIUM…), cooldown, usage |
| `.menustyle detailed` | remember the style for this user |
| `.imagemenu` | generated banner image + the detailed text menu |

## Custom API (v1.1)

A zero-dependency HTTP API (`src/api/server.js`) on port **8791**, started
automatically with the bot (or standalone via `npm run api`). The bot itself
uses it — `.qr` is generated locally by this API first, with an external
fallback. Every response is `{ "ok": true, "data": … }` (errors: `{ ok:false, error }`).

```bash
curl http://127.0.0.1:8791/health
curl http://127.0.0.1:8791/api/status
curl "http://127.0.0.1:8791/api/qr?text=https://example.com" -o qr.png
curl "http://127.0.0.1:8791/api/menu?command=ping"
curl -X POST localhost:8791/api/ai -H 'content-type: application/json' \
     -d '{"prompt":"explain recursion simply"}'
curl -X POST localhost:8791/api/sticker -H 'content-type: application/json' \
     -d '{"mediaBase64":"<base64 image>"}'        # → stickerBase64 (webp)
curl -X POST localhost:8791/api/download -H 'content-type: application/json' \
     -d '{"url":"https://…","audio":true}'        # → /api/files/<token> URL (10 min)
```

Endpoints: `health · status · plugins · commands · menu · stats · calc ·
weather · wiki · currency · translate · short · qr · textimg · font · hash ·
youtube/search · download + files · sticker · sticker/from-url ·
audio/fx · audio/mp3 · image/filter · ai · users/:jid[/coins|/premium] ·
reminders CRUD · pics/cat|dog|waifu|meme · imgsearch · openapi.json`

🔑 routes (media generation, downloads, AI, economy writes) need the
`x-api-key` header **when `NOVA_API_KEY` is set** in `.env`; without a key the
API trusts localhost only (it binds `127.0.0.1` by default). Expensive routes
are rate-limited per IP. Full route list: `GET /api` (HTML) or `/api/openapi.json`.

Keep it alive 24/7: `pm2 start index.js --name nova-md` (then `.restart` works too).

## The systems

| System | What it does |
|---|---|
| **NovaCore router** | Plugins with aliases, per-command cooldowns, permission tiers (user → premium → group-admin → owner), coin costs, stats tracking. Multi-prefix (`. ! #`, owner can `.setprefix`). |
| **VaultDB** | Atomic JSON persistence: users, economy, XP/levels, groups, bans, premium, reminders, reports. Corrupt-file backup, debounced writes. |
| **Economy + Levels** | Coins, daily streaks, work/crime/rob/pay, shop + inventory (potions, shields, lucky charms, lottery, crates), leaderboard. XP from activity with level-up announcements. |
| **Arena games** | Guess-the-number, trivia, hangman, tic-tac-toe vs bot, blackjack vs dealer, slots, coin-flip, RPS — one session per chat, timed out cleanly. |
| **MindChain AI** | Provider chain Groq → Gemini → OpenAI-compatible with per-user memory. **No key?** A built-in offline brain still answers greetings/jokes/time/maths. `.aichat` = always-reply mode in private chat. |
| **Group shields** | Anti-link (3 warnings → kick), flood shield (auto-ignore), warn system, bot-mutes, group bans, welcome/goodbye, tagall/hidetag, full admin suite. |
| **Forge converter** | ffmpeg sticker maker (image + video), MP3 extraction, bass/nightcore/robot/reverse/slow/speed/echo FX, image filters, text-art images. All via `execFile` — no shell injection. |
| **Downloader** | yt-dlp powered `.play` / `.video` / `.dl` / `.igdl` / `.tiktok` / `.fbdl` + `.ytsearch`, with size caps and timeouts. |
| **Pulse scheduler** | `.remind 10m …`, repeating `.every 1h …`, persisted across restarts. |
| **Owner suite** | Public/self mode, prefix & bot-name changes, global bans, premium management, broadcast, reports inbox, DB stats. Eval/shell exist but are **off** unless `ENABLE_EVAL=1` / `ENABLE_EXEC=1`. |
| **Dashboard** | Zero-dependency local web status page at 127.0.0.1:8790. |

## Command map (`.menu` in chat shows the live version)

- **Core** — `.menu .help .menustyle .imagemenu .apiinfo .ping .alive .runtime .profile .rank .report .owner .support`
- **AI** — `.ai .aichat .clearai .story` (premium)
- **Admin** — `.kick .promote .demote .add .tagall .hidetag .open .close .link .revoke .gname .gdesc .warn .warnings .clearwarn .mute .unmute .antilink .welcome .goodbye .gban .ungban .groupsettings`
- **Economy** — `.balance .daily .work .crime .rob .pay .shop .buy .inventory .use .slots .leaderboard`
- **Games** — `.guess .trivia .hangman .tictactoe .blackjack .hit .stand .rps .coinflip`
- **Downloader** — `.play .video .dl .ytsearch .igdl .tiktok .fbdl`
- **Converter** — `.sticker .tomp3 .bass .nightcore .robot .reverse .slow .speed .echo .fxlist .filter .toimg .textart .take`
- **Tools** — `.time .calc .weather .wiki .currency .translate .qr .short .imgsearch .base64 .hash .uuid .password .font .id .save .uptime`
- **Fun** — `.joke .fact .quote .insult .compliment .ship .8ball .coin .dice .rate .mock .cat .dog .waifu .meme .hex`
- **Reminder** — `.remind .every .reminders .cancelremind`
- **Owner** — `.mode .setprefix .setname .ban .unban .banlist .addprem .remprem .premiumlist .broadcast .reports .dbstats .restart .eval .exec`

## Configuration (`.env`)

See `.env.example`. The important ones: `OWNER_NUMBER`, `PAIR_NUMBER`,
`PREFIXES`, AI keys (`GROQ_API_KEY` / `GEMINI_API_KEY` / `OPENAI_API_KEY` —
any one unlocks real AI replies), `MAX_DOWNLOAD_MB`, `DASHBOARD_PORT`.

## Writing your own plugin

Drop a file in `src/plugins/` — it hot-loads on next start, no core edits:

```js
export default {
  name: 'mine', tags: ['Fun'],
  commands: {
    hello: { aliases: ['hi'], desc: 'Say hello', cooldown: 5,
      handler: async (ctx, args) => ctx.reply(`Hello ${ctx.pushName || 'there'}!`) },
  },
  // optional: react to non-command messages (games, AI-chat…)
  onMessage: async (ctx) => { /* return true if consumed */ },
}
```

Handler flags: `ownerOnly`, `adminOnly`, `groupOnly`, `privateOnly`,
`premiumOnly`, `botAdminOnly`, `cooldown` (seconds), `cost` (coins), `react` (emoji).
`ctx` has `reply/react/sendImage/sendAudio/sendSticker/downloadAny/targetJid()` etc.

## Layout

```
index.js            entrypoint: QR/pairing, reconnects, welcome, scheduler, dashboard
config.js           all settings + .env loading
src/core/           router (NovaCore), store (VaultDB), context, systems (shields/scheduler), dashboard
src/api/            custom API server (port 8791) — also used internally by .qr
src/lib/            ai (MindChain), media (Forge/ffmpeg), downloader (yt-dlp), api (no-key web APIs), games (Arena)
src/plugins/        one file per feature area — drop yours in here
data/db.json        runtime database (auto-created)
session/            WhatsApp linked-device session (keep private!)
test/smoke.test.js  tests
```

## Notes & troubleshooting

- **SD-card storage:** plain `npm install` fails creating `.bin` symlinks on
  Android SD cards — use `npm install --bin-links=false --ignore-scripts`.
- **Downloader commands** need `yt-dlp` and **converter** needs `ffmpeg` on the
  server (both are present in this phone's Ubuntu).
- Runtime files (`session/`, `data/db.json`, `.env`) are git-ignored — never share `session/`.
- If WhatsApp logs the device out: delete `session/` and restart to re-pair.
