// schema + 交易 helpers（bun:sqlite、WAL）
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { START_COINS, STARTER_BREED, breedById } from '../../shared/config';

export const DEFAULT_DB_PATH = join(import.meta.dir, '..', 'data', 'game.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  username TEXT, first_name TEXT,
  coins INTEGER NOT NULL,
  free_pull_date TEXT DEFAULT '',
  dm_ok INTEGER DEFAULT 0,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS cats(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, breed_id TEXT, name TEXT,
  energy INTEGER, energy_updated_at INTEGER,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS expeditions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, cat_id INTEGER, hours INTEGER,
  started_at INTEGER, ends_at INTEGER,
  seed TEXT,
  status TEXT CHECK(status IN ('active','claimed')) DEFAULT 'active',
  notified INTEGER DEFAULT 0, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS gacha_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, breed_id TEXT, rarity TEXT, is_free INTEGER,
  refund INTEGER DEFAULT 0, created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_expeditions_status_ends ON expeditions(status, ends_at);
CREATE INDEX IF NOT EXISTS idx_cats_user ON cats(user_id);
`;

export function openDb(path: string = DEFAULT_DB_PATH): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

// 交易 helper：fn 丟例外即 rollback
export function withTx<T>(db: Database, fn: () => T): T {
  return db.transaction(fn)();
}

// 帳號不存在時開戶：START_COINS + STARTER_BREED 贈貓
export function ensureUser(db: Database, id: number, username = '', firstName = ''): void {
  if (db.query('SELECT id FROM users WHERE id=?').get(id)) return;
  const now = Math.floor(Date.now() / 1000);
  const breed = breedById(STARTER_BREED)!;
  withTx(db, () => {
    db.run('INSERT INTO users(id, username, first_name, coins, created_at) VALUES (?,?,?,?,?)', [
      id, username, firstName, START_COINS, now,
    ]);
    db.run(
      'INSERT INTO cats(user_id, breed_id, name, energy, energy_updated_at, created_at) VALUES (?,?,?,?,?,?)',
      [id, breed.id, breed.name, breed.maxEnergy, now, now]
    );
  });
}
