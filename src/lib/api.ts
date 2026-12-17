import type {
  DashboardResponse,
  ImportResult,
  SleepNight,
  UpdateAction,
  UpdateState,
} from './contracts';
import type { ComparisonResponse, FilterOptions } from './filters';
import { MAX_CSV_BYTES } from './limits';

const API_BASE = '/api';

async function responseBody<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      typeof body?.error === 'string'
        ? body.error
        : `Request failed (${response.status}). Please try again.`,
    );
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
