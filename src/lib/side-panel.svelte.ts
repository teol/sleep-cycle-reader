import { onDestroy, tick } from 'svelte';
import * as api from './api';
import type { DashboardResponse, SleepNight } from './contracts';

/** Filters and night details share a panel and a single focus return target. */
export function createSidePanel(dashboard: () => DashboardResponse | null) {
  let opener: HTMLElement | null = null;
  let pending: AbortController | undefined;
  let filtersOpen = $state(false);
  let id = $state<string | null>(null);
  let night = $state.raw<SleepNight | null>(null);
  let loading = $state(false);
  let error = $state('');

  const open = $derived(filtersOpen || id !== null);
  const index = $derived(
    id === null ? -1 : (dashboard()?.trend.findIndex((point) => point.id === id) ?? -1),
  );

  onDestroy(() => pending?.abort());

  function rememberOpener() {
    if (!open && document.activeElement instanceof HTMLElement) opener = document.activeElement;
  }

  async function openNight(next: string) {
    rememberOpener();
    pending?.abort();
    filtersOpen = false;
    id = next;
    error = '';
    const listed = dashboard()?.nights.find((item) => item.id === next);
    if (listed) {
      night = listed;
      loading = false;
      return;
    }

    // Keep the previous night visible until the replacement arrives or fails.
    loading = true;
    const controller = new AbortController();
    pending = controller;
    try {
      const result = await api.night(next, controller.signal);
      if (!controller.signal.aborted) night = result;
    } catch (cause) {
      if (controller.signal.aborted) return;
      night = null;
      error = cause instanceof Error ? cause.message : 'Could not open this night.';
    } finally {
      if (pending === controller) {
        pending = undefined;
        loading = false;
      }
    }
  }

  function clearNight() {
    pending?.abort();
    pending = undefined;
    id = null;
    night = null;
    loading = false;
    error = '';
  }

  async function close() {
    clearNight();
    filtersOpen = false;
    const target = opener;
    opener = null;
    await tick();
    if (!open && target?.isConnected) target.focus({ preventScroll: true });
  }

  function toggleFilters() {
    if (filtersOpen) return void close();
    rememberOpener();
    clearNight();
    filtersOpen = true;
  }

  function neighbor(offset: number) {
    if (index < 0) return;
    const target = dashboard()?.trend[index + offset];
    if (target) return () => void openNight(target.id);
  }

  return {
    openNight,
    toggleFilters,
    close,
    retry() {
      if (id) void openNight(id);
    },
    get open() {
      return open;
    },
    get filtersOpen() {
      return filtersOpen;
    },
    get id() {
      return id;
    },
    get night() {
      return night;
    },
    get date() {
      return dashboard()?.trend[index]?.date;
    },
    get loading() {
      return loading;
    },
    get error() {
      return error;
    },
    get previous() {
      return neighbor(-1);
    },
    get next() {
      return neighbor(1);
    },
  };
}
