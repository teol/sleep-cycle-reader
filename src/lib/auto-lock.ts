export const AUTO_LOCK_STORAGE_KEY = 'sleep-cycle-reader:auto-lock';
/** Minutes without using the application. Zero never locks. */
export const autoLockChoices = [0, 5, 15, 60] as const;
const CHECK_INTERVAL = 10_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

const valid = (value: unknown) => autoLockChoices.find((minutes) => minutes === Number(value)) ?? 0;
/** Read once: activity checks it on every movement. */
let chosen: number | undefined;

export function autoLockMinutes(): number {
  if (chosen === undefined) {
    chosen = 0;
    // A choice that could only be kept for this window overrides the saved one.
    for (const storage of ['sessionStorage', 'localStorage'] as const)
      try {
        const stored = window[storage].getItem(AUTO_LOCK_STORAGE_KEY);
        if (stored !== null) {
          chosen = valid(stored);
          break;
        }
      } catch {
        // Storage refused: try the other one.
      }
  }
  return chosen;
}

/**
 * Locking reloads the page, so a choice must be stored to last: `saved` for every start, `window`
 * until this window closes, `refused` when nothing can keep it and the previous choice stays.
 */
export function setAutoLockMinutes(minutes: number): 'saved' | 'window' | 'refused' {
  const value = valid(minutes);
  try {
    if (value) localStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(value));
    else localStorage.removeItem(AUTO_LOCK_STORAGE_KEY);
    chosen = value;
    try {
      sessionStorage.removeItem(AUTO_LOCK_STORAGE_KEY);
    } catch {
      // Nothing was kept there.
    }
    return 'saved';
  } catch {
    try {
      sessionStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(value));
      chosen = value;
      return 'window';
    } catch {
      return 'refused';
    }
  }
}

/** Calls back once the chosen time has passed without any activity in the window. */
export function watchInactivity(onidle: () => void): () => void {
  let last = Date.now();
  const check = () => {
    const minutes = autoLockMinutes();
    // Compares dates: timers stop while the computer sleeps.
    const idle = minutes > 0 && Date.now() - last >= minutes * 60_000;
    if (idle) {
      // Counts again from here: an absence on the lock screen must not lock again after unlocking.
      last = Date.now();
      onidle();
    }
    return idle;
  };
  const active = () => {
    // The first movement after a long absence must lock, not count as presence.
    if (!check()) last = Date.now();
  };
  const timer = setInterval(check, CHECK_INTERVAL);
  document.addEventListener('visibilitychange', check);
  for (const name of ACTIVITY)
    window.addEventListener(name, active, { passive: true, capture: true });
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    for (const name of ACTIVITY) window.removeEventListener(name, active, { capture: true });
  };
}
