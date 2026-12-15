import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.js';
import {
  configurationError,
  environmentSchema,
  projectRoot,
  resolveStartupCsvPath,
} from './config.js';

async function main() {
  const parsed = environmentSchema.safeParse(process.env);
  if (!parsed.success) throw configurationError(parsed.error);
  const config = parsed.data;
  const csvPath = resolveStartupCsvPath(config.SLEEP_CSV_PATH);
  const buildDir = resolve(projectRoot, 'build');
  const staticDir = existsSync(resolve(buildDir, 'index.html')) ? buildDir : undefined;
  const app = await createApp({
    databasePath: config.DATABASE_PATH,
    csvPath,
    staticDir,
    appPort: config.PORT,
  });
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    try {
      await app.close();
    } catch {
      process.exitCode = 1;
    }
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  try {
    // HOST is validated but never used to broaden network exposure.
    await app.listen({ host: '127.0.0.1', port: config.PORT });
    console.info(`Sleep Cycle Reader is listening on http://127.0.0.1:${config.PORT}`);
  } catch {
    await shutdown();
    throw new Error('Unable to start the local HTTP server. Check whether its port is in use.');
  }
}

main().catch((error: unknown) => {
  // Only our configuration errors are safe to expose; dependency errors may contain private paths.
  console.error(
    error instanceof Error && error.message.startsWith('Invalid configuration:')
      ? error.message
      : 'Unable to start Sleep Cycle Reader. Check configuration, database access, CSV format, and migrations.',
  );
  process.exitCode = 1;
});
