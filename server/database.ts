import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { projectRoot } from './config.js';
import * as schema from './schema.js';

export type SleepDatabase = ReturnType<typeof drizzle<typeof schema>>;

/**
 * AEGIS-256 encrypts and authenticates every page, and Argon2id derives its key from the password:
 * three passes over 256 MiB, about half a second on a 2024 laptop.
 * These values are not stored in the file. Changing any of them, or the normalization below, locks
 * everybody out of their data: read old databases with the old values first.
 */
const CIPHER = [
  "cipher = 'aegis'",
  "algorithm = 'aegis-256'",
  'tcost = 3',
  `mcost = ${256 * 1024}`,
  'pcost = 1',
];
/** The same password can be typed as different code points, depending on the keyboard and system. */
const passwordBytes = (password: string) => Buffer.from(password.normalize('NFC'), 'utf8');

export class WrongPasswordError extends Error {
  constructor() {
    super('That password is not correct.');
    this.name = 'WrongPasswordError';
  }
}

/** Opens the file without migrating it. Without a password, it must not be encrypted. */
export function connect(path: string, password?: string): Database.Database {
  const sqlite = new Database(path);
  try {
    // Temporary files would not be encrypted: sorting and checking a large database can write them.
    sqlite.pragma('temp_store = MEMORY');
    if (password !== undefined) {
      for (const setting of CIPHER) sqlite.pragma(setting);
      const key = passwordBytes(password);
      sqlite.key(key);
      key.fill(0);
      // The key is only used, and so proven, by the first read.
      try {
        sqlite.prepare('SELECT count(*) FROM sqlite_master').get();
      } catch (error) {
        if ((error as { code?: unknown }).code === 'SQLITE_NOTADB') throw new WrongPasswordError();
        throw error;
      }
    }
    return sqlite;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

/** Encrypts a connected file with a new password, or decrypts it with `undefined`. */
export function rekey(sqlite: Database.Database, password: string | undefined) {
  // A write-ahead log does not allow it, and a journal file would contain the previous pages.
  sqlite.pragma('journal_mode = MEMORY');
  if (password !== undefined) for (const setting of CIPHER) sqlite.pragma(setting);
  const key = password === undefined ? Buffer.alloc(0) : passwordBytes(password);
  sqlite.rekey(key);
  key.fill(0);
}

export function openDatabase(path: string, password?: string) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const sqlite = connect(path, password);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('busy_timeout = 5000');
    sqlite.function('unicode_lower', { deterministic: true }, (value: unknown) =>
      typeof value === 'string' ? value.toLowerCase() : null,
    );
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: resolve(projectRoot, 'drizzle') });
    return { db, sqlite };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
