export const AUTO_LOCK_STORAGE_KEY = 'sleep-cycle-reader:auto-lock';
/** Minutes without using the application. Zero never locks. */
export const autoLockChoices = [0, 5, 15, 60] as const;
const CHECK_INTERVAL = 10_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

const valid = (value: unknown) => autoLockChoices.find((minutes) => minutes === Number(value)) ?? 0;
/** The choice in effect in this window, even when storage refuses it. */
let chosen: number | undefined;

export function autoLockMinutes(): number {
  if (chosen === undefined) {
    try {
      chosen = valid(localStorage.getItem(AUTO_LOCK_STORAGE_KEY));
    } catch {
      chosen = 0;
    }
  }
  return chosen;
}

/** Applies the choice to this window. False when it could not be kept for the next start. */
export function setAutoLockMinutes(minutes: number): boolean {
  chosen = valid(minutes);
  try {
    if (chosen) localStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(chosen));
    else localStorage.removeItem(AUTO_LOCK_STORAGE_KEY);
    return true;
  } catch {
    return false;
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
