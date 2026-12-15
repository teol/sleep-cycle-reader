import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { projectRoot } from './config.js';
import * as schema from './schema.js';

export type SleepDatabase = ReturnType<typeof drizzle<typeof schema>>;

export function openDatabase(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const sqlite = new Database(path);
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
