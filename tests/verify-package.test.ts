import { describe, expect, it } from 'vitest';
import { unexpectedFiles } from '../scripts/verify-package.mjs';

describe('packaged files', () => {
  it('accepts the application and its dependencies', () => {
    expect(
      unexpectedFiles([
        '/package.json',
        '/build/index.html',
        '/dist/electron.js',
        '/drizzle/0000_synthetic.sql',
        '/node_modules/better-sqlite3/lib/database.js',
        '\\node_modules\\better-sqlite3\\prebuilds\\win32-x64.node',
      ]),
    ).toEqual([]);
  });

  it('refuses private data and other repository files', () => {
    const paths = [
      'My complete sleep data.csv',
      'data/sleep.sqlite',
      'dist/copy.sqlite-wal',
      'build\\export.CSV',
      'dist/.env',
      'tests/fixtures/synthetic.ts',
    ];
    expect(unexpectedFiles(paths)).toHaveLength(paths.length);
  });
});
