import { untrack } from 'svelte';

interface ViewRequest<T> {
  active: () => boolean;
  params: () => string;
  refresh: () => number;
  validate: (params: Record<string, string>) => string | null;
  load: (params: string, signal: AbortSignal) => Promise<T>;
  fallback: string;
}

/** A mounted view keeps its last successful result while hidden, but cancels pending work. */
export function createViewRequest<T>(view: ViewRequest<T>) {
  let attempt = $state(0);
  const params = $derived(view.params());
  const key = $derived(JSON.stringify([params, view.refresh(), attempt]));
  let result = $state.raw<{ key: string; data: T | null; error: string } | null>(null);
  // Hide stale data and errors synchronously, before the next effect starts.
  const current = $derived(result?.key === key ? result : null);

  async function load(query: string, requestKey: string, signal: AbortSignal) {
    try {
      const data = await view.load(query, signal);
      if (!signal.aborted) result = { key: requestKey, data, error: '' };
    } catch (cause) {
      if (signal.aborted) return;
      const error = cause instanceof Error && cause.message ? cause.message : view.fallback;
      result = { key: requestKey, data: null, error };
    }
  }

  $effect(() => {
    if (!view.active()) return;
    const requestKey = key;
    if (untrack(() => current?.data)) return;

    const error = view.validate(Object.fromEntries(new URLSearchParams(params)));
    if (error) {
      result = { key: requestKey, data: null, error };
      return;
    }
    result = null;
    const controller = new AbortController();
    void load(params, requestKey, controller.signal);
    return () => controller.abort();
  });

  return {
    get data() {
      return current?.data ?? null;
    },
    get error() {
      return current?.error;
    },
    get loading() {
      return current === null;
    },
    retry() {
      attempt += 1;
    },
  };
}
