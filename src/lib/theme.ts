import { get, readonly, writable } from 'svelte/store';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = Exclude<ThemePreference, 'system'>;

// Keep this key and the resolution rules in sync with the prepaint script in app.html.
export const THEME_STORAGE_KEY = 'sleep-cycle-reader:theme';
export const SYSTEM_THEME_QUERY = '(prefers-color-scheme: dark)';

export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  return preference === 'system' ? (prefersDark ? 'dark' : 'light') : preference;
}

export function readThemePreference(storage: Pick<Storage, 'getItem'> | null): ThemePreference {
  try {
    return parseThemePreference(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

const preference = writable<ThemePreference>('system');
const resolved = writable<ResolvedTheme>('light');
/** The theme on screen. It follows the system until someone chooses light or dark. */
export const activeTheme = readonly(resolved);

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(SYSTEM_THEME_QUERY).matches;
}

function applyTheme(next: ThemePreference, prefersDark = systemPrefersDark()): void {
  const theme = resolveTheme(next, prefersDark);
  resolved.set(theme);
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  // Match --paper in app.css; the single metadata element lives in app.html.
  if (meta) meta.content = theme === 'dark' ? '#171a38' : '#f2f3fb';
}

/** Apply immediately, even if browser storage is unavailable. Call from client-side UI. */
export function setThemePreference(next: ThemePreference): void {
  if (typeof window === 'undefined') return;
  const normalized = parseThemePreference(next);
  preference.set(normalized);
  applyTheme(normalized);
  try {
    const storage = browserStorage();
    if (normalized === 'system') storage?.removeItem(THEME_STORAGE_KEY);
    else storage?.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Private browsing / blocked storage must not prevent changing the current theme.
  }
}

/** Install once in the root layout. The returned cleanup removes both browser listeners. */
export function initializeTheme(): () => void {
  if (typeof window === 'undefined') return () => {};
  const storage = browserStorage();
  const media =
    typeof window.matchMedia === 'function' ? window.matchMedia(SYSTEM_THEME_QUERY) : null;
  const initial = readThemePreference(storage);
  preference.set(initial);
  applyTheme(initial, media?.matches ?? false);

  const onSystemChange = (event: MediaQueryListEvent) => {
    if (get(preference) === 'system') applyTheme('system', event.matches);
  };
  const onStorageChange = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    if (event.storageArea && event.storageArea !== storage) return;
    const next = parseThemePreference(event.newValue);
    preference.set(next);
    applyTheme(next, media?.matches ?? false);
  };
  media?.addEventListener('change', onSystemChange);
  window.addEventListener('storage', onStorageChange);
  return () => {
    media?.removeEventListener('change', onSystemChange);
    window.removeEventListener('storage', onStorageChange);
  };
}
