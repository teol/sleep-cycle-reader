import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { UpdateService } from './updates.js';

/** Both server/ (tsx, tests) and dist/ (production bundle) sit directly under the project root. */
export const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const defaultDatabasePath = resolve(projectRoot, 'data/sleep.sqlite');

const port = z.coerce.number().int().min(1).max(65535);
const filePath = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0'), 'Path must not contain NUL.');

export const environmentSchema = z.object({
  HOST: z.enum(['localhost', '127.0.0.1', '::1', '[::1]']).optional(),
  PORT: port.default(3210),
  DATABASE_PATH: filePath.default(defaultDatabasePath),
  SLEEP_CSV_PATH: z.union([z.literal(''), filePath]).optional(),
});

export function resolveStartupCsvPath(
  configuredPath: string | undefined,
  defaultPath = resolve(projectRoot, 'My complete sleep data.csv'),
): string | undefined {
  if (configuredPath === '') return undefined;
  if (configuredPath !== undefined) return configuredPath;
  return existsSync(defaultPath) ? defaultPath : undefined;
}

export const appOptionsSchema = z
  .object({
    databasePath: filePath.default(defaultDatabasePath),
    csvPath: filePath.optional(),
    staticDir: filePath.optional(),
    logger: z.union([z.boolean(), z.record(z.string(), z.unknown())]).optional(),
    appPort: port.default(3210),
    updates: z.custom<UpdateService>().optional(),
    protection: z.boolean().default(false),
  })
  .strict();

export function configurationError(error: z.ZodError): Error {
  // Do not include submitted values (which may contain paths or private content).
  return new Error(
    `Invalid configuration: ${error.issues.map((issue) => `${issue.path.join('.') || 'options'}: ${issue.message}`).join('; ')}`,
  );
}
