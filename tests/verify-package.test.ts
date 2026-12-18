import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPackage } from '@electron/asar';
import { describe, expect, it } from 'vitest';
import verifyPackage, { unexpectedFiles } from '../scripts/verify-package.mjs';

describe('packaged files', () => {
  it('rejects a CSV inside the application archive during packaging', async () => {
    const appOutDir = mkdtempSync(join(tmpdir(), 'sleep-package-test-'));
    try {
      const source = join(appOutDir, 'source');
      const resources = join(appOutDir, 'resources');
      mkdirSync(join(source, 'build'), { recursive: true });
      mkdirSync(join(resources, 'app.asar.unpacked'), { recursive: true });
      writeFileSync(join(source, 'build', 'export.csv'), 'synthetic');
      await createPackage(source, join(resources, 'app.asar'));

      await expect(verifyPackage({ appOutDir, electronPlatformName: 'linux' })).rejects.toThrow(
        'build/export.csv',
      );
    } finally {
      rmSync(appOutDir, { recursive: true, force: true });
    }
  });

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
