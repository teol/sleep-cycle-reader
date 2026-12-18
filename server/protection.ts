import type { FastifyInstance } from 'fastify';
import {
  changePasswordSchema,
  currentPasswordSchema,
  newPasswordSchema,
  type ProtectionState,
} from '../src/lib/contracts.js';
import { WrongPasswordError } from './database.js';
import { LockedError, UnfinishedStartOverError, type Vault } from './vault.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** The route neither reads nor writes sleep data. Every other API route refuses when locked. */
    whileLocked?: boolean;
  }
}

/** Passwords are only held by the request that carries them, and never appear in an error. */
export function registerProtectionRoutes(app: FastifyInstance, vault: Vault) {
  const options = { bodyLimit: 16 * 1024, config: { whileLocked: true } };
  const state = (): ProtectionState =>
    vault.supported
      ? { supported: true, encrypted: vault.encrypted, locked: vault.locked }
      : { supported: false };

  const route = <T>(
    action: string,
    schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } } | null,
    /** False when the action does not apply to the current state. */
    applies: () => boolean,
    run: (input: T) => void,
  ) =>
    app.post(`/api/protection/${action}`, options, async (request, reply) => {
      if (!vault.supported || !applies())
        return reply.code(409).send({ error: 'This is not available right now.' });
      const parsed = schema ? schema.safeParse(request.body) : null;
      if (parsed && !parsed.success)
        return reply.code(400).send({ error: 'The password is missing, too short or too long.' });
      try {
        run(parsed?.data as T);
      } catch (error) {
        if (error instanceof WrongPasswordError)
          return reply.code(403).send({ error: error.message });
        if (error instanceof LockedError) throw error;
        if (error instanceof UnfinishedStartOverError)
          return reply.code(500).send({ error: error.message });
        return reply.code(500).send({
          error:
            action === 'unlock'
              ? 'Your sleep data could not be opened. Check that your disk is not full, then try again.'
              : 'Nothing was changed. Check that your disk is not full, then try again.',
        });
      }
      return state();
    });

  app.get('/api/protection', options, async () => state());
  route(
    'unlock',
    currentPasswordSchema,
    () => vault.locked,
    ({ password }) => vault.unlock(password),
  );
  route(
    'lock',
    null,
    () => vault.encrypted,
    () => vault.lock(),
  );
  route(
    'enable',
    newPasswordSchema,
    () => !vault.encrypted,
    ({ password }) => vault.rewrite(undefined, password),
  );
  route(
    'change',
    changePasswordSchema,
    () => vault.encrypted && !vault.locked,
    (input) => vault.rewrite(input.password, input.newPassword),
  );
  route(
    'disable',
    currentPasswordSchema,
    () => vault.encrypted && !vault.locked,
    ({ password }) => vault.rewrite(password, undefined),
  );
  route(
    'start-over',
    null,
    () => vault.locked,
    () => vault.startOver(),
  );
}
