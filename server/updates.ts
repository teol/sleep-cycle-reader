import type { FastifyInstance } from 'fastify';
import { updateActions, type UpdateAction, type UpdateState } from '../src/lib/contracts.js';

/** Implemented by the desktop application (electron/updates.ts); the web server has none. */
export interface UpdateService {
  state(): UpdateState;
  /** Starts an action without waiting for it. False when it does not apply to the current state. */
  start(action: UpdateAction): boolean;
}

export function registerUpdateRoutes(app: FastifyInstance, updates: UpdateService | undefined) {
  // A locked application can still be updated.
  const options = { config: { whileLocked: true } };
  app.get(
    '/api/updates',
    options,
    async (): Promise<UpdateState> => updates?.state() ?? { supported: false },
  );
  app.post<{ Params: { action: string } }>(
    '/api/updates/:action',
    options,
    async (request, reply) => {
      const action = updateActions.find((name) => name === request.params.action);
      if (!action) return reply.code(404).send({ error: 'API route not found.' });
      if (!updates?.start(action))
        return reply.code(409).send({ error: 'This update step is not available right now.' });
      return updates.state();
    },
  );
}
