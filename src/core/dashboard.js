// Local-only dashboard: http://127.0.0.1:<port> — status, plugins, stats. No deps.
import http from 'http'

export function startDashboard({ store, registry, config, connectionState }) {
  const startedAt = store.data.stats.startedAt
  const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body) }
  const server = http.createServer((req, res) => {
    const url = req.url || '/'
    if (url === '/health') return send(res, 200, 'application/json', JSON.stringify({ ok: true }))
    if (url === '/api/status') {
      const s = store.data
      return send(res, 200, 'application/json', JSON.stringify({
        bot: s.settings.botName || config.botName, version: config.version,
        uptimeMs: Date.now() - startedAt, mode: s.settings.mode,
        connection: connectionState(),
        commandsServed: s.stats.commands, users: Object.keys(s.users).length,
        groups: Object.keys(s.groups).length, chats: Object.keys(s.chats).length,
        plugins: registry.plugins.length, commands: registry.list().length,
        topCommands: Object.entries(s.stats.perCommand).sort((a, b) => b[1] - a[1]).slice(0, 10),
      }))
    }
    if (url === '/api/plugins') return send(res, 200, 'application/json', JSON.stringify(registry.list().map(c => ({ name: c.name, aliases: c.aliases, tags: c.tags, desc: c.desc || '' }))))
    if (url === '/') {
      return send(res, 200, 'text/html', `<!doctype html><title>${config.botName} dashboard</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui;margin:24px;background:#0f0a1f;color:#eee}h1{color:#b7a6ff}.card{background:#1d1435;border-radius:14px;padding:16px;margin:12px 0}code{color:#ffd479}</style>
<h1>⚡ ${config.botName} dashboard</h1><p>Custom API docs: <a style="color:#ffd479" href="http://${config.api?.host || '127.0.0.1'}:${config.api?.port || 8791}/api">/api</a></p><div id="app" class="card">Loading…</div>
<script>fetch('/api/status').then(r=>r.json()).then(d=>{document.getElementById('app').innerHTML='<b>'+d.bot+'</b> v'+d.version+'<br>Uptime: <code>'+Math.floor(d.uptimeMs/1000)+'s</code> • Connection: <code>'+d.connection+'</code><br>Commands served: <code>'+d.commandsServed+'</code> • Users: <code>'+d.users+'</code> • Plugins: <code>'+d.plugins+'</code> • Commands: <code>'+d.commands+'</code><br><br>Top: '+d.topCommands.map(x=>x[0]+' ×'+x[1]).join(', ')}).catch(e=>document.getElementById('app').textContent='Error: '+e)</script>`)
    }
    return send(res, 404, 'text/plain', 'not found')
  })
  server.listen(config.dashboard.port, config.dashboard.host, () => {
    console.log(`[dashboard] http://${config.dashboard.host}:${config.dashboard.port}`)
  })
  return server
}
