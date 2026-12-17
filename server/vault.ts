import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { connect, openDatabase, rekey, type SleepDatabase } from './database.js';

const PLAIN_HEADER = Buffer.from('SQLite format 3\0', 'latin1');

/** Everything in an encrypted file looks random, including the header that identifies SQLite. */
function isEncrypted(path: string): boolean {
  if (!existsSync(path)) return false;
  const file = openSync(path, 'r');
  try {
    const header = Buffer.alloc(PLAIN_HEADER.length);
    const length = readSync(file, header, 0, header.length, 0);
    return length > 0 && !header.equals(PLAIN_HEADER);
  } finally {
    closeSync(file);
  }
}

function removeDatabase(path: string) {
  for (const suffix of ['', '-wal', '-shm', '-journal'])
    rmSync(`${path}${suffix}`, { force: true });
}

export class LockedError extends Error {
  constructor() {
    super('Your sleep data is locked.');
    this.name = 'LockedError';
  }
}

/** Owns the database file, which may be encrypted and is then only open between unlock and lock. */
export class Vault {
  #open: ReturnType<typeof openDatabase> | undefined;
  #encrypted = false;
  readonly #path: string;
  /** Passwords need a file to encrypt, and an interface that can ask for them. */
  readonly supported: boolean;

  constructor(path: string, protection: boolean) {
    this.#path = path;
    this.supported = protection && path !== ':memory:';
    if (this.supported) {
      // Left behind if the application stopped while rewriting. It may not be encrypted.
      removeDatabase(this.#rewritten);
      this.#encrypted = isEncrypted(path);
    }
    if (!this.#encrypted) this.#open = openDatabase(path);
  }

  get #rewritten() {
    return `${this.#path}.new.sqlite`;
  }
  get encrypted() {
    return this.#encrypted;
  }
  get locked() {
    return this.#encrypted && !this.#open;
  }
  /** Read it for each use: locking and rewriting close the previous connection. */
  get db(): SleepDatabase {
    if (this.locked) throw new LockedError();
    this.#open ??= openDatabase(this.#path);
    return this.#open.db;
  }

  unlock(password: string) {
    if (this.locked) this.#open = openDatabase(this.#path, password);
  }

  lock() {
    if (this.#encrypted) this.close();
  }

  close() {
    this.#open?.sqlite.close();
    this.#open = undefined;
  }

  /**
   * Encrypts, changes the password, or decrypts when `next` is undefined. The new file is complete
   * and has been read back before it replaces the old one, so that a crash, a full disk or a wrong
   * password leaves the previous data as it was.
   */
  rewrite(current: string | undefined, next: string | undefined) {
    if (this.locked) throw new LockedError();
    const { sqlite } = (this.#open ??= openDatabase(this.#path));
    const copy = this.#rewritten;
    removeDatabase(copy);
    try {
      // Nothing can be written before the copy ends: every statement here is synchronous.
      const [checkpoint] = sqlite.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[];
      if (checkpoint?.busy) throw new Error('The database is in use by another process.');
      copyFileSync(this.#path, copy);
      const target = connect(copy, current);
      try {
        rekey(target, next);
      } finally {
        target.close();
      }
      this.#verify(copy, next);
      const file = openSync(copy, 'r+');
      fsyncSync(file);
      closeSync(file);

      this.close();
      // SQLite removes the log with the last connection. One that remains belongs to the old file.
      if (existsSync(`${this.#path}-wal`))
        throw new Error('The database is in use by another process.');
      renameSync(copy, this.#path);
    } catch (error) {
      this.#open ??= openDatabase(this.#path, current);
      throw error;
    } finally {
      removeDatabase(copy);
    }
    this.#encrypted = next !== undefined;
    try {
      this.#open = openDatabase(this.#path, next);
    } catch {
      // The change is made all the same: the database is locked, or opens at its next use.
    }
  }

  #verify(path: string, password: string | undefined) {
    const count = (database: ReturnType<typeof connect>) =>
      database.prepare('SELECT count(*) AS nights FROM sleep_nights').get() as { nights: number };
    const copy = connect(path, password);
    try {
      const [result] = copy.pragma('integrity_check') as { integrity_check: string }[];
      if (
        result?.integrity_check !== 'ok' ||
        count(copy).nights !== count(this.#open!.sqlite).nights
      )
        throw new Error('The rewritten database is not complete.');
    } finally {
      copy.close();
    }
    if (isEncrypted(path) !== (password !== undefined))
      throw new Error('The rewritten database does not have the expected protection.');
  }

  /**
   * Starts again with an empty database when the password is lost. The encrypted file is kept beside
   * it under another name, in case the password comes back.
   */
  startOver() {
    if (!this.locked) return;
    const date = new Date().toISOString().slice(0, 19).replaceAll(/[-:]/g, '').replace('T', '-');
    const base = this.#path.replace(/\.sqlite$/, '');
    let kept = `${base}-locked-${date}.sqlite`;
    for (let copy = 2; existsSync(kept); copy += 1) kept = `${base}-locked-${date}-${copy}.sqlite`;
    renameSync(this.#path, kept);
    // After a crash, the log may hold nights that the main file does not have yet.
    for (const suffix of ['-wal', '-shm'])
      if (existsSync(`${this.#path}${suffix}`))
        renameSync(`${this.#path}${suffix}`, `${kept}${suffix}`);
    this.#encrypted = false;
    this.#open = openDatabase(this.#path);
  }
}
