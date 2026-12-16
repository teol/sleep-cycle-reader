import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: [
        'server/**/*.ts',
        'electron/**/*.ts',
        'src/lib/contracts.ts',
        'src/lib/format.ts',
        'src/lib/filters.ts',
        'src/lib/comparison-format.ts',
        'src/lib/metrics.ts',
        'src/lib/periods.ts',
      ],
      exclude: ['server/index.ts', 'electron/main.ts'],
      reporter: ['text', 'html', 'lcov'],
      thresholds: { lines: 85, functions: 85, branches: 80, statements: 85 },
    },
  },
});
