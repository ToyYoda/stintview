// Runs the unchanged Cloudflare Worker on one's own server (SPEC A32, self-hosting).
// Public side: this small HTTP server. Miniflare/workerd listens on the loopback interface only.
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, accessSync, constants } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { save } from './backup.mjs';

const root = path.dirname(fileURLToPath(import.meta.url)), web = path.join(root, 'web');
const env = process.env, data = path.resolve(env.DATA_DIR ?? '/data');
const backups = env.BACKUP_DIR && path.resolve(env.BACKUP_DIR);
const fail = text => { console.error(text); process.exit(1); };
const origin = env.ORIGIN ?? '';
const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
if (!local && !(URL.canParse(origin) && origin.startsWith('https://') && new URL(origin).origin === origin))
  fail('ORIGIN must be the public https address without a trailing slash.');
for (const key of ['ADMIN_DISCORD_ID', 'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET']) if (!env[key]) fail(key + ' is missing.');
if (!env.VAPID_PUBLIC !== !env.VAPID_PRIVATE) fail('Set both VAPID keys or neither.');
mkdirSync(data, { recursive: true });
if (backups) { mkdirSync(backups, { recursive: true }); accessSync(backups, constants.W_OK); }

const bindings = { SELF_HOSTED: '1', PILOT_CAR_ENTRY_ID: 'car',
  CATALOG_URL: env.CATALOG_URL ?? 'https://raw.githubusercontent.com/ToyYoda/stintview/main/apps/cloud/catalog/iracing.json' };
for (const key of ['ORIGIN', 'ADMIN_DISCORD_ID', 'DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'VAPID_PUBLIC', 'VAPID_PRIVATE', 'PILOT_TEAM_ID'])
  if (env[key]) bindings[key] = env[key];
const options = {
  name: 'stintview', modules: true, scriptPath: path.join(root, 'worker.js'), host: '127.0.0.1', port: 0, cf: false,
  compatibilityDate: '2026-05-01', bindings, d1Databases: ['DB'], d1Persist: path.join(data, 'd1'),
  durableObjects: { TEAMS: { className: 'TeamObject', useSQLite: true } }, durableObjectsPersist: path.join(data, 'do'),
};
const mf = new Miniflare(options);
const db = await mf.getD1Database('DB');
await db.prepare('CREATE TABLE IF NOT EXISTS applied_migrations(name TEXT PRIMARY KEY)').run();
const done = new Set((await db.prepare('SELECT name FROM applied_migrations').all()).results.map(row => row.name));
for (const file of readdirSync(path.join(root, 'migrations')).filter(name => name.endsWith('.sql')).sort()) {
  if (done.has(file)) continue;
  const parts = readFileSync(path.join(root, 'migrations', file), 'utf8').split(';').filter(part => part.trim());
  await db.batch([...parts.map(part => db.prepare(part)), db.prepare('INSERT INTO applied_migrations VALUES (?)').bind(file)]);
  console.log('Migration', file);
}
// The live relay serves one team. With a single team there is nothing to configure.
if (!bindings.PILOT_TEAM_ID) {
  const teams = (await db.prepare('SELECT teamId FROM teams LIMIT 2').all()).results;
  if (teams.length === 1) {
    bindings.PILOT_TEAM_ID = teams[0].teamId;
    await mf.setOptions(options);
  } else console.log(teams.length ? 'Several teams: set PILOT_TEAM_ID for live telemetry.' : 'No team yet: restart once after creating it.');
}
const inner = await mf.ready;

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png',
  webp: 'image/webp', webmanifest: 'application/manifest+json' };
const secure = { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };
const LIMIT = 1024 * 1024;
const isApi = url => url === '/api' || url.startsWith('/api/');
// Only a plain path counts, so an encoded or dotted one never reaches Miniflare's own /cdn-cgi routes.
const target = raw => { try { const url = new URL(raw, 'http://x'); return url.host === 'x' ? url : undefined; } catch { return undefined; } };
function forward(req, url) {
  return http.request({ host: inner.hostname, port: inner.port, method: req.method, path: url.pathname + url.search,
    headers: { ...req.headers, host: inner.host } });
}

const server = http.createServer((req, res) => {
  const url = target(req.url);
  const end = code => { res.writeHead(code, secure).end(); };
  if (!url) return end(400);
  if (isApi(url.pathname)) {
    if (Number(req.headers['content-length'] ?? 0) > LIMIT) return end(413);
    const up = forward(req, url);
    let size = 0;
    req.on('data', chunk => { size += chunk.length; if (size > LIMIT) { up.destroy(); req.destroy(); } });
    up.on('response', reply => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
    up.on('error', () => res.headersSent ? res.destroy() : end(502));
    res.on('close', () => up.destroy());
    return void req.pipe(up);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
  let name;
  try { name = decodeURIComponent(url.pathname); } catch { return end(400); }
  const file = path.resolve(web, '.' + (name === '/' ? '/index.html' : name));
  if (name.includes('\0') || !file.startsWith(web + path.sep) || path.basename(file).startsWith('_') || !existsSync(file) || !statSync(file).isFile()) return end(404);
  res.writeHead(200, { ...secure, 'content-type': types[path.extname(file).slice(1)] ?? 'application/octet-stream',
    'cache-control': name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
});
server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const url = target(req.url);
  if (!url || !isApi(url.pathname)) return void socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  const up = forward(req, url);
  const reply = answer => {
    let text = `HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\n`;
    for (let i = 0; i < answer.rawHeaders.length; i += 2) text += `${answer.rawHeaders[i]}: ${answer.rawHeaders[i + 1]}\r\n`;
    return text + '\r\n';
  };
  up.on('upgrade', (answer, other, first) => {
    other.on('error', () => socket.destroy());
    socket.on('close', () => other.destroy());
    other.on('close', () => socket.destroy());
    socket.write(reply(answer));
    if (first.length) socket.write(first);
    if (head.length) other.write(head);
    other.pipe(socket).pipe(other);
  });
  up.on('response', answer => { socket.end(`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\nConnection: close\r\n\r\n`); answer.resume(); });
  up.on('error', () => socket.destroy());
  up.end();
});

const cleanup = async () => { try { await (await mf.getWorker()).scheduled({ cron: '*/15 * * * *' }); } catch (error) { console.error('Cleanup failed', error); } };
let saving = false;
async function daily() {
  const today = new Date().toISOString().slice(0, 10);
  if (!backups || saving || existsSync(path.join(backups, today))) return;
  saving = true;
  try { console.log('Backup', await save(data, backups)); } catch (error) { console.error('Backup failed', error); } finally { saving = false; }
}
const races = async () => { try { await (await mf.getWorker()).scheduled({ cron: '0 4 * * *' }); } catch (error) { console.error('Race list update failed', error); } };
await cleanup();
await daily();
void races();
const timers = [setInterval(cleanup, 15 * 60000), setInterval(daily, 30 * 60000), setInterval(races, 24 * 3600000)];
const port = Number(env.PORT ?? 8797);
server.listen(port, env.HOST ?? '0.0.0.0', () => console.log('READY', origin, 'port', port));
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  timers.forEach(clearInterval);
  server.close(); server.closeAllConnections();
  await mf.dispose();
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
