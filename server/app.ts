import { resolve } from 'node:path';
import Fastify, { LogController, type FastifyServerOptions } from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import {
  comparisonQuerySchema,
  dashboardQuerySchema,
  noteEffectsQuerySchema,
  optionsQuerySchema,
} from '../src/lib/contracts.js';
import { comparison } from './comparison.js';
import { appOptionsSchema, configurationError } from './config.js';
import { dashboard, findNight, options as filterChoices } from './dashboard.js';
import { ImportError, importSleepCsv, importSleepFile, MAX_CSV_BYTES } from './import.js';
import { noteEffects } from './note-effects.js';
import { registerProtectionRoutes } from './protection.js';
import { registerUpdateRoutes, type UpdateService } from './updates.js';
import { LockedError, Vault } from './vault.js';

export interface AppOptions {
  databasePath?: string;
  csvPath?: string;
  staticDir?: string;
  logger?: FastifyServerOptions['logger'];
  /** Additional permitted Origin port; the development UI also uses 5173. */
  appPort?: number;
  /** Only the desktop application can update itself. */
  updates?: UpdateService;
  /** Lets the interface encrypt the database with a password: only for the desktop application. */
  protection?: boolean;
}

function loopbackHost(host: string): boolean {
  const match = /^(localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/i.exec(host);
  return !!match && (!match[2] || (Number(match[2]) >= 1 && Number(match[2]) <= 65535));
}

function allowedOrigin(origin: string, appPort: number): boolean {
  try {
    const url = new URL(origin);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin === origin &&
      !url.username &&
      !url.password &&
      loopbackHost(url.host) &&
      [appPort, 5173].includes(Number(url.port || (url.protocol === 'https:' ? 443 : 80)))
    );
  } catch {
    return false;
  }
}

function requestPath(url: string): string {
  try {
    return decodeURIComponent(url.split('?')[0] ?? '');
  } catch {
    return url.split('?')[0] ?? '';
  }
}

export async function createApp(options: AppOptions = {}) {
  const config = appOptionsSchema.safeParse(options);
  if (!config.success) throw configurationError(config.error);
  const settings = config.data;
  const app = Fastify({
    logger: (settings.logger as FastifyServerOptions['logger']) ?? false,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: MAX_CSV_BYTES,
    trustProxy: false,
  });
  const vault = new Vault(settings.databasePath, settings.protection);
  app.addHook('onClose', async () => vault.close());
  try {
    app.addHook('onRequest', async (request, reply) => {
      const path = requestPath(request.url);
      if (path === '/api' || path.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
      if (!loopbackHost(request.headers.host ?? ''))
        return reply.code(403).send({ error: 'Only loopback hosts are allowed.' });
      const origin = request.headers.origin;
      if (origin !== undefined && !allowedOrigin(origin, settings.appPort))
        return reply.code(403).send({ error: 'Origin is not allowed.' });
      if (
        request.method === 'POST' &&
        request.routeOptions.url?.startsWith('/api/') &&
        request.headers['x-requested-with'] !== 'sleep-cycle-reader'
      ) {
        return reply.code(403).send({ error: 'X-Requested-With: sleep-cycle-reader is required.' });
      }
      if (
        vault.locked &&
        request.routeOptions.url?.startsWith('/api/') &&
        !request.routeOptions.config.whileLocked
      )
        throw new LockedError();
    });
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof LockedError) return reply.code(423).send({ error: error.message });
      if (error instanceof ImportError)
        return reply.code(error.statusCode).send({ error: error.message });
      const code = (error as { code?: string }).code;
      if (code === 'FST_REQ_FILE_TOO_LARGE' || code === 'FST_ERR_CTP_BODY_TOO_LARGE')
        return reply.code(413).send({ error: 'Upload exceeds the 16 MiB limit.' });
      if (code === 'FST_FILES_LIMIT' || code === 'FST_FIELDS_LIMIT' || code === 'FST_PARTS_LIMIT')
        return reply.code(400).send({ error: 'Upload exactly one CSV file and no other fields.' });
      const status = (error as { statusCode?: number }).statusCode;
      if (status && status >= 400 && status < 500)
        return reply.code(status).send({
          error:
            status === 415 ? 'Expected multipart/form-data with one CSV file.' : 'Invalid request.',
        });
      return reply.code(500).send({ error: 'An internal error occurred.' });
    });
    await app.register(multipart, {
      limits: { fileSize: MAX_CSV_BYTES, files: 1, fields: 0, parts: 1 },
    });
    app.get('/api/health', { config: { whileLocked: true } }, async () => ({ status: 'ok' }));
    app.get('/api/dashboard', async (request, reply) => {
      const parsed = dashboardQuerySchema.safeParse(request.query);
      if (!parsed.success)
        return reply.code(400).send({
          error: `Invalid dashboard query: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        });
      return dashboard(vault.db, parsed.data);
    });
    app.get('/api/options', async (request, reply) => {
      const parsed = optionsQuerySchema.safeParse(request.query);
      if (!parsed.success)
        return reply.code(400).send({
          error: `Invalid options query: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        });
      return filterChoices(vault.db, parsed.data);
    });
    app.get('/api/compare', async (request, reply) => {
      const parsed = comparisonQuerySchema.safeParse(request.query);
      if (!parsed.success)
        return reply.code(400).send({
          error: `Invalid comparison query: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        });
      return comparison(vault.db, parsed.data);
    });
    app.get('/api/note-effects', async (request, reply) => {
      const parsed = noteEffectsQuerySchema.safeParse(request.query);
      if (!parsed.success)
        return reply.code(400).send({
          error: `Invalid note effects query: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        });
      return noteEffects(vault.db, parsed.data);
    });
    app.get<{ Params: { id: string } }>('/api/nights/:id', async (request, reply) => {
      const night = findNight(vault.db, request.params.id);
      return night ?? reply.code(404).send({ error: 'Night not found.' });
    });
    app.post('/api/import', async (request) => {
      if (!request.isMultipart())
        throw new ImportError('Expected multipart/form-data with one CSV file.', 415);
      let file: Buffer | undefined;
      // Consume all parts before importing so an extra field/file cannot cause a partial import.
      for await (const part of request.parts()) {
        if (part.type !== 'file' || file)
          throw new ImportError('Upload exactly one CSV file and no other fields.');
        file = await part.toBuffer();
      }
      if (!file) throw new ImportError('Upload exactly one CSV file.');
      return importSleepCsv(vault.db, file);
    });
    registerUpdateRoutes(app, settings.updates);
    registerProtectionRoutes(app, vault);
    if (settings.staticDir) {
      await app.register(fastifyStatic, {
        root: resolve(settings.staticDir),
        wildcard: false,
        setHeaders(response) {
          response.header('X-Content-Type-Options', 'nosniff');
          response.header(
            'Content-Security-Policy',
            "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
          );
        },
      });
    }
    app.setNotFoundHandler((request, reply) => {
      const path = requestPath(request.url);
      if (path === '/api' || path.startsWith('/api/'))
        return reply.code(404).send({ error: 'API route not found.' });
      if (settings.staticDir && (request.method === 'GET' || request.method === 'HEAD'))
        return reply.type('text/html').sendFile('index.html');
      return reply.code(404).send({ error: 'Route not found.' });
    });
    if (settings.csvPath) importSleepFile(vault.db, settings.csvPath);
    await app.ready();
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
