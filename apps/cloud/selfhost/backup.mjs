import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

/** Copies every SQLite file consistently while the service runs. Only complete copies get a final name. */
export async function save(data, target, now = new Date(), keep = 14) {
  const name = now.toISOString().slice(0, 10), part = path.join(target, name + '.part');
  rmSync(part, { recursive: true, force: true });
  const files = readdirSync(data, { recursive: true }).map(String).filter(file => file.endsWith('.sqlite'));
  if (!files.length) throw Error('no-databases');
  for (const file of files) {
    const copy = path.join(part, file);
    mkdirSync(path.dirname(copy), { recursive: true });
    const db = new DatabaseSync(path.join(data, file), { readOnly: true });
    try { await backup(db, copy); } finally { db.close(); }
    const check = new DatabaseSync(copy);
    try {
      if (check.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw Error('damaged-copy');
    } finally { check.close(); }
  }
  rmSync(path.join(target, name), { recursive: true, force: true });
  renameSync(part, path.join(target, name));
  const old = readdirSync(target).filter(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry)).sort().slice(0, -keep);
  for (const entry of old) rmSync(path.join(target, entry), { recursive: true, force: true });
  return path.join(target, name);
}
