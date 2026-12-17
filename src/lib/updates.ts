import { get, readonly, writable } from 'svelte/store';
import * as api from './api';
import type { UpdateAction, UpdateState } from './contracts';

export const UPDATE_STORAGE_KEY = 'sleep-cycle-reader:check-updates';
const POLL_INTERVAL = 500;

const state = writable<UpdateState | null>(null);
/** Null until the service has answered. */
export const updateState = readonly(state);
const failure = writable('');
/** The service itself did not answer, unlike the failures it reports in its state. */
export const updateFailure = readonly(failure);

let timer: ReturnType<typeof setTimeout> | undefined;

const busy = (current: UpdateState | null) =>
  current?.supported === true && ['checking', 'downloading', 'installing'].includes(current.phase);

async function follow(request: Promise<UpdateState>): Promise<void> {
  clearTimeout(timer);
  try {
    const next = await request;
    state.set(next);
    failure.set('');
  } catch (cause) {
    failure.set(cause instanceof Error ? cause.message : 'Updates are not available right now.');
  }
  // Also after a failure: the step goes on in the service, and only its end gives control back.
  clearTimeout(timer);
  if (busy(get(state))) timer = setTimeout(() => void follow(api.updates()), POLL_INTERVAL);
}

let requesting = false;

/** Does nothing while a step is requested or running, or where the application cannot update itself. */
export async function runUpdate(action: UpdateAction): Promise<void> {
  if (requesting) return;
  requesting = true;
  try {
    if (!get(state)) await follow(api.updates());
    const current = get(state);
    if (!current?.supported || busy(current)) return;
    // An update that is already downloaded only has to be installed.
    if (action === 'check' && current.phase === 'ready') return;
    await follow(api.update(action));
  } finally {
    requesting = false;
  }
}

/** Off unless chosen: the application otherwise makes no network request of its own. */
export function checksAtStartup(): boolean {
  try {
    return localStorage.getItem(UPDATE_STORAGE_KEY) === 'startup';
  } catch {
    return false;
  }
}

export function setChecksAtStartup(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(UPDATE_STORAGE_KEY, 'startup');
    else localStorage.removeItem(UPDATE_STORAGE_KEY);
  } catch {
    // Without storage, the choice cannot outlive this window.
  }
}

/** Call once from client-side UI. The returned cleanup stops following the current step. */
export function initializeUpdates(): () => void {
  void follow(api.updates()).then(() => {
    const current = get(state);
    // The service outlives the window on macOS: opening another one does not check again.
    if (checksAtStartup() && current?.supported && current.phase === 'idle')
      void runUpdate('check');
  });
  return () => clearTimeout(timer);
}
