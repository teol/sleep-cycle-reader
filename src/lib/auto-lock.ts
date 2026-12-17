export const AUTO_LOCK_STORAGE_KEY = 'sleep-cycle-reader:auto-lock';
/** Minutes without using the application. Zero never locks. */
export const autoLockChoices = [0, 5, 15, 60] as const;
const CHECK_INTERVAL = 10_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

export function autoLockMinutes(): number {
  try {
    const stored = Number(localStorage.getItem(AUTO_LOCK_STORAGE_KEY));
    return autoLockChoices.find((minutes) => minutes === stored) ?? 0;
  } catch {
    return 0;
  }
}

export function setAutoLockMinutes(minutes: number): void {
  try {
    if (minutes) localStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(minutes));
    else localStorage.removeItem(AUTO_LOCK_STORAGE_KEY);
  } catch {
    // Without storage, the choice cannot outlive this window.
  }
}

/** Calls back once the chosen time has passed without any activity in the window. */
export function watchInactivity(onidle: () => void): () => void {
  let last = Date.now();
  const check = () => {
    const minutes = autoLockMinutes();
    // Compares dates: timers stop while the computer sleeps.
    const idle = minutes > 0 && Date.now() - last >= minutes * 60_000;
    if (idle) onidle();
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
