import { existsSync } from 'node:fs';
import type { UpdateAction, UpdateState } from '../src/lib/contracts.js';
import type { UpdateService } from '../server/updates.js';

const RELEASES_URL = 'https://github.com/teol/sleep-cycle-reader/releases';

/** The part of electron-updater used here. */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  requestHeaders: Record<string, unknown> | null;
  on(event: 'error', listener: () => void): unknown;
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown;
  checkForUpdates(): Promise<{
    isUpdateAvailable: boolean;
    updateInfo: { version: string };
  } | null>;
  /** Resolves with the paths of the downloaded files. */
  downloadUpdate(): Promise<string[]>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export type PackageKind = 'mac' | 'nsis' | 'appimage' | 'deb';

/**
 * electron-updater would trust the `package-type` resource alone. electron-builder makes the deb and
 * the AppImage at the same time from one folder, so an AppImage may carry the deb's marker.
 * APPIMAGE alone is not proof either: programs started from another AppImage inherit it, and the
 * updater replaces the file it names.
 */
export function packageKind(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  execPath: string,
  packageType: string | undefined,
): PackageKind | undefined {
  if (platform === 'darwin') return 'mac';
  if (platform === 'win32') return 'nsis';
  if (platform !== 'linux') return undefined;
  if (env.APPIMAGE && env.APPDIR && execPath.startsWith(env.APPDIR.replace(/\/*$/, '/')))
    return 'appimage';
  return packageType?.trim() === 'deb' ? 'deb' : undefined;
}

export interface UpdateServiceOptions {
  updater: Updater;
  currentVersion: string;
  method: 'application' | 'browser';
  openExternal(url: string): Promise<void>;
  /** The next version may start before this one has quit. */
  beforeInstall(): void;
  /**
   * The application must keep running, for example because the administrator password was refused.
   * When `quitting` is true, the updater is about to quit it all the same.
   */
  installFailed(quitting: boolean): void;
}

export function createUpdateService(options: UpdateServiceOptions): UpdateService {
  const { updater } = options;
  const state: Extract<UpdateState, { supported: true }> = {
    supported: true,
    currentVersion: options.currentVersion,
    method: options.method,
    phase: 'idle',
    latestVersion: null,
    progress: 0,
    error: null,
  };

  // Nothing is downloaded or installed without being asked for.
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  // Its messages contain private paths.
  updater.logger = null;
  // electron-updater identifies each installation with a random number, for staged rollouts that
  // this project does not use. Send the same one for everybody.
  updater.requestHeaders = { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' };

  let installers: string[] = [];
  let installError: (() => void) | undefined;
  updater.on('error', () => installError?.());
  updater.on('download-progress', ({ percent }) => {
    state.progress = Math.min(100, Math.max(0, Math.round(percent)));
  });

  async function check() {
    const before = state.phase;
    state.phase = 'checking';
    try {
      const result = await updater.checkForUpdates();
      if (!result) throw new Error('The updater is inactive.');
      state.phase = result.isUpdateAvailable ? 'available' : 'current';
      state.latestVersion = result.isUpdateAvailable ? result.updateInfo.version : null;
    } catch {
      state.phase = before;
      state.error = 'Could not check for updates. Check your connection, then try again.';
    }
  }

  async function download() {
    if (state.method === 'browser') {
      try {
        await options.openExternal(
          `${RELEASES_URL}/tag/v${encodeURIComponent(state.latestVersion ?? '')}`,
        );
      } catch {
        state.error = `Could not open your browser. The update is on ${RELEASES_URL}.`;
      }
      return;
    }
    state.phase = 'downloading';
    state.progress = 0;
    try {
      installers = await updater.downloadUpdate();
      state.phase = 'ready';
    } catch {
      state.phase = 'available';
      state.error = 'Could not download the update. Check your connection, then try again.';
    }
  }

  function install() {
    state.phase = 'installing';
    // Installing a deb blocks this process: let the interface show the new phase first.
    setTimeout(() => {
      // Security software may have removed it. The updater would not report that on Windows, and
      // would delete the running AppImage before noticing.
      if (!installers.every((path) => existsSync(path))) {
        state.phase = 'available';
        state.error = 'The downloaded update is no longer on this computer. Download it again.';
        return;
      }
      // Linux failures are reported before quitAndInstall returns. A Windows installer that cannot
      // start is reported just after, when the updater has already planned to quit.
      let quitting = false;
      installError = () => {
        installError = undefined;
        options.installFailed(quitting);
        state.phase = 'ready';
        state.error = 'The update was not installed. Try again, or install it from GitHub.';
      };
      options.beforeInstall();
      try {
        // Not silent: Windows shows the progress, and asks for administrator rights if needed.
        updater.quitAndInstall(false, true);
        quitting = true;
      } catch {
        installError?.();
      }
    }, 600);
  }

  const steps: Record<UpdateAction, { from: (typeof state.phase)[]; run: () => unknown }> = {
    check: { from: ['idle', 'current', 'available'], run: check },
    download: { from: ['available'], run: download },
    install: { from: ['ready'], run: install },
  };

  return {
    state: () => ({ ...state }),
    start(action) {
      const step = steps[action];
      if (!step.from.includes(state.phase)) return false;
      state.error = null;
      void step.run();
      return true;
    },
  };
}
