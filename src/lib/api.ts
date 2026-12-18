import type {
  DashboardResponse,
  ImportResult,
  ProtectionState,
  SleepNight,
  UpdateAction,
  UpdateState,
} from './contracts';
import type { ComparisonResponse, FilterOptions, NoteEffectsResponse } from './filters';
import { MAX_CSV_BYTES } from './limits';

const API_BASE = '/api';

/** The database is encrypted, and needs its password before anything can be read. */
export class LockedError extends Error {}

async function responseBody<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body?.error === 'string'
        ? body.error
        : `Request failed (${response.status}). Please try again.`;
    throw response.status === 423 ? new LockedError(message) : new Error(message);
  }
  if (!body) throw new Error('The server returned an unreadable response. Please try again.');
  return body as T;
}

export async function dashboard(params: string, signal: AbortSignal): Promise<DashboardResponse> {
  return responseBody<DashboardResponse>(
    await fetch(`${API_BASE}/dashboard?${params}`, { signal }),
  );
}

export async function compare(params: string, signal: AbortSignal): Promise<ComparisonResponse> {
  return responseBody<ComparisonResponse>(await fetch(`${API_BASE}/compare?${params}`, { signal }));
}

export async function noteEffects(
  params: string,
  signal: AbortSignal,
): Promise<NoteEffectsResponse> {
  return responseBody<NoteEffectsResponse>(
    await fetch(`${API_BASE}/note-effects?${params}`, { signal }),
  );
}

export async function options(params: string, signal: AbortSignal): Promise<FilterOptions> {
  return responseBody<FilterOptions>(await fetch(`${API_BASE}/options?${params}`, { signal }));
}

export async function night(id: string, signal: AbortSignal): Promise<SleepNight> {
  return responseBody<SleepNight>(
    await fetch(`${API_BASE}/nights/${encodeURIComponent(id)}`, { signal }),
  );
}

export async function updates(): Promise<UpdateState> {
  return responseBody<UpdateState>(await fetch(`${API_BASE}/updates`));
}

export async function update(action: UpdateAction): Promise<UpdateState> {
  return responseBody<UpdateState>(
    await fetch(`${API_BASE}/updates/${action}`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'sleep-cycle-reader' },
    }),
  );
}

export async function protection(): Promise<ProtectionState> {
  return responseBody<ProtectionState>(await fetch(`${API_BASE}/protection`));
}

interface ProtectionInputs {
  unlock: { password: string };
  enable: { password: string };
  change: { password: string; newPassword: string };
  disable: { password: string };
  lock: undefined;
  'start-over': undefined;
}
export async function protect<Action extends keyof ProtectionInputs>(
  action: Action,
  ...[input]: ProtectionInputs[Action] extends undefined ? [] : [ProtectionInputs[Action]]
): Promise<ProtectionState> {
  return responseBody<ProtectionState>(
    await fetch(`${API_BASE}/protection/${action}`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'sleep-cycle-reader',
        ...(input ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
    }),
  );
}

async function importFile(file: File, signal: AbortSignal): Promise<ImportResult> {
  if (file.size > MAX_CSV_BYTES) throw new Error('Upload exceeds the 16 MiB limit.');
  const form = new FormData();
  form.append('file', file);
  return responseBody<ImportResult>(
    await fetch(`${API_BASE}/import`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'sleep-cycle-reader' },
      body: form,
      signal,
    }),
  );
}

export { importFile as import };
