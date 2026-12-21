import type {RaceSql} from './catalog';

export interface TeamStorage {
  sql:RaceSql;
  transactionSync<T>(fn:()=>T):T;
}

export function teamSchema(sql:RaceSql) {
  sql.exec('CREATE TABLE IF NOT EXISTS former_names(memberId TEXT PRIMARY KEY,displayName TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS plans(entry TEXT PRIMARY KEY,payload TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS replies(entry TEXT,member TEXT,id TEXT,payload TEXT,PRIMARY KEY(entry,member,id))');
  sql.exec('CREATE TABLE IF NOT EXISTS receipts(id TEXT,member TEXT,status TEXT,seen INTEGER DEFAULT 0,PRIMARY KEY(id,member))');
  sql.exec('CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY,entry TEXT,member TEXT,payload TEXT NOT NULL)');
  sql.exec('CREATE INDEX IF NOT EXISTS notices_entry ON notices(entry)');
  sql.exec('CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS revisions(slotId TEXT PRIMARY KEY,revision INTEGER NOT NULL)');
  // Includes reassignment and revocation. Every vehicle of a slot shares its registration inputs.
  for(const [operation,row] of [['INSERT','NEW'],['DELETE','OLD'],['UPDATE','NEW']]) {
    sql.exec(`CREATE TRIGGER IF NOT EXISTS revision_${operation} AFTER ${operation} ON registrations BEGIN
      INSERT INTO revisions VALUES (${row}.slotId,1)
      ON CONFLICT(slotId) DO UPDATE SET revision=revision+1;
    END`);
  }
}
