import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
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

/** Writes the file to the disk. */
function syncFile(path: string) {
  const file = openSync(path, 'r+');
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}

/** Writes a new or renamed name to the disk. Windows cannot open a folder, and records it anyway. */
function syncFolder(path: string) {
  if (process.platform === 'win32') return;
  const folder = openSync(dirname(path), 'r');
  try {
    fsyncSync(folder);
  } finally {
    closeSync(folder);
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

/** Some encrypted files were set aside, others not yet: the database cannot be opened. */
export class UnfinishedStartOverError extends Error {
  constructor(
    message = 'Starting again did not finish. Check that your disk is not full, then start again.',
  ) {
    super(message);
    this.name = 'UnfinishedStartOverError';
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
      try {
        this.#setAside();
      } catch {
        // Finished by the next attempt to start again. Until then, nothing can be opened.
      }
      this.#encrypted = isEncrypted(path) || existsSync(this.#startingOver);
    }
    if (!this.#encrypted) this.#open = openDatabase(path);
  }

  get #rewritten() {
    return `${this.#path}.new.sqlite`;
  }
  /** Holds the name of the encrypted files while they are being set aside. */
  get #startingOver() {
    return `${this.#path}.start-over`;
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
    if (!this.locked) return;
    if (existsSync(this.#startingOver)) throw new UnfinishedStartOverError();
    // Opening a missing file would create an empty database in its place.
    if (!existsSync(this.#path)) throw new Error('The database file is missing.');
    this.#open = openDatabase(this.#path, password);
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
      syncFile(copy);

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
      // Otherwise a power cut could bring back the previous file, unencrypted after `enable`.
      syncFolder(this.#path);
    } catch {
      // The new file is in place, and the system will record it soon.
    }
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
    if (!existsSync(this.#startingOver)) {
      const date = new Date().toISOString().slice(0, 19).replaceAll(/[-:]/g, '').replace('T', '-');
      const base = this.#path.replace(/\.sqlite$/, '');
      let kept = `${base}-locked-${date}.sqlite`;
      for (let copy = 2; existsSync(kept); copy += 1)
        kept = `${base}-locked-${date}-${copy}.sqlite`;
      try {
        writeFileSync(this.#startingOver, basename(kept));
        syncFile(this.#startingOver);
        syncFolder(this.#startingOver);
      } catch (error) {
        rmSync(this.#startingOver, { force: true });
        throw error;
      }
    }
    try {
      this.#setAside();
    } catch (error) {
      throw error instanceof UnfinishedStartOverError ? error : new UnfinishedStartOverError();
    }
    this.#encrypted = false;
    try {
      this.#open = openDatabase(this.#path);
    } catch {
      // The encrypted files are set aside all the same: the new database opens at its next use.
    }
  }

  /**
   * Moves every file of the encrypted database to the name chosen by `startOver`. The name is
   * written first, so that a move interrupted by an error or a crash is finished, not half done.
   * Running it again after the move, when a power cut brought the name back, changes nothing.
   */
  #setAside() {
    if (!existsSync(this.#startingOver)) return;
    const name = readFileSync(this.#startingOver, 'utf8');
    const kept = join(dirname(this.#path), name);
    // A name cut short was written before any file moved. The main file moves last: once it is
    // set aside, the move is complete, and the files at the path belong to the new database.
    if (/^[^/\\]+-locked-[\d-]+\.sqlite$/.test(name) && !existsSync(kept)) {
      // After a crash, the log may hold nights that the main file does not have yet.
      const moving = ['-wal', '-shm', ''].filter((suffix) => existsSync(`${this.#path}${suffix}`));
      // Two versions of the same file cannot be told apart: keep both, and move nothing.
      if (moving.some((suffix) => existsSync(`${kept}${suffix}`)))
        throw new UnfinishedStartOverError(
          `Starting again stopped: ${name} already has some of the files to set aside, and none was replaced.`,
        );
      for (const suffix of moving) renameSync(`${this.#path}${suffix}`, `${kept}${suffix}`);
      syncFolder(this.#path);
    }
    rmSync(this.#startingOver);
    // Otherwise a power cut could bring the name back after the new database is created.
    syncFolder(this.#path);
  }
}
