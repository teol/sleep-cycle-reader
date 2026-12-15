import { defineConfig } from 'tsup';

export default defineConfig({
  // Outputs must stay directly under dist/: server/config.ts resolves the project root from there.
  entry: { index: 'server/index.ts', electron: 'electron/main.ts' },
  outDir: 'dist',
  format: 'esm',
  platform: 'node',
  target: 'node22',
  clean: true,
  external: ['better-sqlite3', 'electron'],
});
