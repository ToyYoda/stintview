// End-to-end check of the self-hosted server with synthetic accounts. No outside connection.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'stintview-smoke-'));
const port = 19880, base = `http://127.0.0.1:${port}`, origin = `http://localhost:${port}`;
const data = path.join(tmp, 'data'), backups = path.join(tmp, 'backup');
let child, log = '';
// The shared race list, served locally instead of from GitHub.
const races = readFileSync(new URL('../catalog/iracing.json', import.meta.url));
const list = http.createServer((_, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(races));
await new Promise(done => list.listen(0, '127.0.0.1', done));
const catalogUrl = `http://127.0.0.1:${list.address().port}/iracing.json`;
async function start() {
  log = '';
  child = spawn(process.execPath, ['server.mjs'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(port), HOST: '127.0.0.1',
    ORIGIN: origin, ADMIN_DISCORD_ID: '100', DISCORD_CLIENT_ID: 'test', DISCORD_CLIENT_SECRET: 'test', DATA_DIR: data, BACKUP_DIR: backups, CATALOG_URL: catalogUrl } });
  child.stdout.on('data', x => log += x); child.stderr.on('data', x => log += x);
  for (let i = 0; !log.includes('READY'); i++) { if (i > 300 || child.exitCode !== null) throw Error(log); await new Promise(r => setTimeout(r, 100)); }
}
const stop = () => new Promise(done => { child.once('exit', done); child.kill('SIGTERM'); });
const raw = text => new Promise((done, fail) => {
  const socket = net.connect(port, '127.0.0.1', () => socket.write(text)); let answer = '';
  const finish = () => { socket.destroy(); done(answer); };
  socket.on('data', x => { answer += x; if (answer.includes('\r\n\r\n')) finish(); }); socket.on('error', fail); setTimeout(finish, 5000).unref();
});
const headers = { cookie: '__Host-session=t', origin, 'x-csrf-token': 'csrf', 'content-type': 'application/json' };
const call = (url, body, method = body ? 'POST' : 'GET') => fetch(base + '/api/v1/' + url, { method, headers, body: body && JSON.stringify(body) });
const d1 = () => { const folder = path.join(data, 'd1/miniflare-D1DatabaseObject'); return new DatabaseSync(path.join(folder, readdirSync(folder).find(x => /^[0-9a-f]+\.sqlite$/.test(x)))); };
try {
  await start();
  assert.equal((await fetch(base + '/api/v1/health')).status, 200);
  const page = await fetch(base + '/');
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(await page.text(), /id="root"/);
  assert.equal((await fetch(base + '/api/v1/session')).status, 401);
  for (const url of ['/cdn-cgi/mf/scheduled', '/api/../cdn-cgi/mf/scheduled', '//localhost/cdn-cgi/mf/scheduled', '/..%2f..%2fserver.mjs', '/%2e%2e/server.mjs', '/_headers'])
    assert.match(await raw(`GET ${url} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 40[04]/, url);
  assert.equal((await call('join', { code: 'x'.repeat(1100000) }).catch(() => ({ status: 413 }))).status, 413);
  const login = await fetch(base + '/api/v1/auth/discord', { redirect: 'manual' });
  assert.equal(new URL(login.headers.get('location')).searchParams.get('redirect_uri'), origin + '/api/v1/auth/discord/callback');
  await stop();
  // On Windows the killed server's workerd can hold the file for a moment.
  let db;
  for (let i = 0; ; i++) {
    try { db = d1(); db.exec("INSERT INTO users VALUES ('u','100')"); break; }
    catch (error) { db?.close(); if (i > 50 || !/disk I\/O|locked|busy/.test(error.message)) throw error; await new Promise(r => setTimeout(r, 200)); }
  }
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(createHash('sha256').update('t').digest('hex'), 'u', 'csrf', Date.now() + 3600000);
  db.close();
  await start();
  const { teamId } = await (await call('teams', { name: 'Smoke' })).json();
  assert.ok(teamId);
  // The race list arrives by itself at start, without anybody importing it.
  for (let i = 0; !(await (await call('catalog')).json()).length; i++) { assert.ok(i < 50, 'race list published'); await new Promise(r => setTimeout(r, 100)); }
  const connect = protocol => raw(`GET /api/v1/teams/${teamId}/stream?planner=1 HTTP/1.1\r\nHost: x\r\nOrigin: ${protocol}\r\nCookie: __Host-session=t\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
  assert.match(await connect(origin), /^HTTP\/1\.1 101/);
  assert.doesNotMatch(await connect('https://evil.example'), /^HTTP\/1\.1 101/);
  await call(`teams/${teamId}/roster`, { type: 'profile', displayName: 'Alex', maxDrive: 2, maxActive: 3 });
  rmSync(backups, { recursive: true, force: true });
  await stop(); await start();
  assert.ok(!log.includes('Migration'), 'migrations run once');
  assert.equal((await (await call('teams')).json())[0].name, 'Smoke');
  assert.match(JSON.stringify(await (await call(`teams/${teamId}/roster`)).json()), /Alex/);
  const [day] = readdirSync(backups);
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
  // Restore: the copy alone must bring everything back.
  await stop(); rmSync(data, { recursive: true, maxRetries: 50, retryDelay: 200 }); const { cpSync } = await import('node:fs'); cpSync(path.join(backups, day), data, { recursive: true });
  await start();
  assert.match(JSON.stringify(await (await call(`teams/${teamId}/roster`)).json()), /Alex/);
  await stop();
  console.log('SMOKE OK');
} catch (error) { console.error(log); throw error; }
finally { list.close(); if (child?.exitCode === null) child.kill(); try { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
