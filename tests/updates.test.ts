import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUpdateService, packageKind, type Updater } from '../electron/updates.js';
import { createApp } from '../server/app.js';
import type { UpdateService } from '../server/updates.js';

class FakeUpdater extends EventEmitter implements Updater {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  logger: unknown = console;
  requestHeaders: Record<string, unknown> | null = null;
  checkForUpdates = vi.fn<Updater['checkForUpdates']>(async () => ({
    isUpdateAvailable: true,
    updateInfo: { version: '0.2.0' },
  }));
  downloadUpdate = vi.fn<Updater['downloadUpdate']>(async () => []);
  quitAndInstall = vi.fn<Updater['quitAndInstall']>();
}

function setup(method: 'application' | 'browser' = 'application') {
  const updater = new FakeUpdater();
  const openExternal = vi.fn(async (_url: string) => {});
  const beforeInstall = vi.fn();
  const installFailed = vi.fn();
  const service = createUpdateService({
    updater,
    currentVersion: '0.1.0',
    method,
    openExternal,
    beforeInstall,
    installFailed,
  });
  const phase = (expected: string) =>
    vi.waitFor(() => expect(service.state()).toMatchObject({ phase: expected }));
  return { updater, service, openExternal, beforeInstall, installFailed, phase };
}

describe('desktop updates', () => {
  it('never downloads, installs or identifies the installation on its own', () => {
    const { updater, service } = setup();
    expect(updater).toMatchObject({
      autoDownload: false,
      autoInstallOnAppQuit: false,
      logger: null,
      requestHeaders: { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' },
    });
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(service.state()).toMatchObject({ phase: 'idle', currentVersion: '0.1.0' });
  });

  it('reports that the installed version is the latest', async () => {
    const { updater, service, phase } = setup();
    updater.checkForUpdates.mockResolvedValue({
      isUpdateAvailable: false,
      updateInfo: { version: '0.1.0' },
    });
    expect(service.start('check')).toBe(true);
    expect(service.state()).toMatchObject({ phase: 'checking' });
    await phase('current');
    expect(service.state()).toMatchObject({ latestVersion: null });
  });

  it('recovers from failed checks without exposing their cause', async () => {
    const { updater, service, phase } = setup();
    updater.checkForUpdates.mockRejectedValueOnce(new Error('/Users/private/path'));
    service.start('check');
    await phase('idle');
    expect(service.state()).toMatchObject({ error: expect.stringContaining('Could not check') });
    expect(JSON.stringify(service.state())).not.toContain('private');

    updater.checkForUpdates.mockResolvedValueOnce(null);
    service.start('check');
    await phase('idle');
    expect(service.state()).toMatchObject({ error: expect.any(String) });

    service.start('check');
    await phase('available');
    expect(service.state()).toMatchObject({ latestVersion: '0.2.0', error: null });
  });

  it('accepts only the steps that apply', async () => {
    const { updater, service, phase } = setup();
    expect(service.start('download')).toBe(false);
    expect(service.start('install')).toBe(false);
    service.start('check');
    expect(service.start('check')).toBe(false);
    await phase('available');
    expect(service.start('install')).toBe(false);
    service.start('download');
    expect(service.start('download')).toBe(false);
    await phase('ready');
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
  });

  it('follows a download and lets a failed one be retried', async () => {
    const { updater, service, phase } = setup();
    service.start('check');
    await phase('available');
    updater.downloadUpdate.mockRejectedValueOnce(new Error('offline'));
    service.start('download');
    updater.emit('download-progress', { percent: 41.6 });
    expect(service.state()).toMatchObject({ phase: 'downloading', progress: 42 });
    await phase('available');
    expect(service.state()).toMatchObject({ error: expect.stringContaining('Could not download') });
    service.start('download');
    expect(service.state()).toMatchObject({ progress: 0, error: null });
    await phase('ready');
  });

  it('opens the release page where the application cannot replace itself', async () => {
    const { updater, service, openExternal, phase } = setup('browser');
    service.start('check');
    await phase('available');
    service.start('download');
    expect(openExternal).toHaveBeenCalledWith(
      'https://github.com/teol/sleep-cycle-reader/releases/tag/v0.2.0',
    );
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    expect(service.state()).toMatchObject({ phase: 'available', error: null });

    openExternal.mockRejectedValueOnce(new Error('no browser'));
    service.start('download');
    await vi.waitFor(() =>
      expect(service.state()).toMatchObject({ error: expect.stringContaining('browser') }),
    );
  });

  describe('installation', () => {
    beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout'] }));
    afterEach(() => void vi.useRealTimers());

    async function ready(files: string[] = []) {
      const context = setup();
      context.updater.downloadUpdate.mockResolvedValue(files);
      context.service.start('check');
      await vi.advanceTimersByTimeAsync(0);
      context.service.start('download');
      await vi.advanceTimersByTimeAsync(0);
      expect(context.service.state()).toMatchObject({ phase: 'ready' });
      return context;
    }

    it('makes room for the next version, then installs and restarts', async () => {
      const { updater, service, beforeInstall, installFailed } = await ready();
      service.start('install');
      expect(service.state()).toMatchObject({ phase: 'installing' });
      expect(updater.quitAndInstall).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true);
      expect(beforeInstall).toHaveBeenCalledBefore(updater.quitAndInstall);
      expect(installFailed).not.toHaveBeenCalled();
      expect(service.state()).toMatchObject({ phase: 'installing' });
    });

    it('stays open when the installer cannot start once the application is quitting', async () => {
      const { updater, service, installFailed } = await ready();
      // Like the Windows updater, which starts the installer without waiting for it.
      updater.quitAndInstall.mockImplementation(() =>
        process.nextTick(() => updater.emit('error')),
      );
      for (const attempt of [1, 2]) {
        service.start('install');
        await vi.advanceTimersByTimeAsync(600);
        expect(installFailed).toHaveBeenCalledTimes(attempt);
        expect(installFailed).toHaveBeenLastCalledWith(true);
        expect(service.state()).toMatchObject({
          phase: 'ready',
          error: expect.stringContaining('was not installed'),
        });
      }
      updater.emit('error');
      expect(installFailed).toHaveBeenCalledTimes(2);
    });

    it('downloads again an installer that has disappeared', async () => {
      const { updater, service, beforeInstall } = await ready(['/nowhere/installer.exe']);
      service.start('install');
      vi.runAllTimers();
      expect(beforeInstall).not.toHaveBeenCalled();
      expect(updater.quitAndInstall).not.toHaveBeenCalled();
      expect(service.state()).toMatchObject({
        phase: 'available',
        error: expect.stringContaining('no longer'),
      });
      expect(service.start('download')).toBe(true);
    });

    it('keeps running when the installation is refused', async () => {
      const { updater, service, installFailed } = await ready();
      updater.quitAndInstall.mockImplementationOnce(() => void updater.emit('error'));
      service.start('install');
      vi.runAllTimers();
      expect(installFailed).toHaveBeenCalledTimes(1);
      expect(installFailed).toHaveBeenCalledWith(false);
      expect(service.state()).toMatchObject({
        phase: 'ready',
        error: expect.stringContaining('was not installed'),
      });
      updater.quitAndInstall.mockImplementationOnce(() => {
        throw new Error('synthetic');
      });
      service.start('install');
      vi.runAllTimers();
      expect(installFailed).toHaveBeenCalledTimes(2);
    });
  });
});

describe('package kind', () => {
  const mounted = { APPIMAGE: '/home/someone/App.AppImage', APPDIR: '/tmp/.mount_App' };

  it('recognizes each installer', () => {
    expect(packageKind('darwin', {}, '/Applications/App', undefined)).toBe('mac');
    expect(packageKind('win32', {}, 'C:\\App\\app.exe', undefined)).toBe('nsis');
    expect(packageKind('linux', {}, '/opt/App/app', 'deb\n')).toBe('deb');
    expect(packageKind('linux', mounted, '/tmp/.mount_App/app', undefined)).toBe('appimage');
  });

  it('is not misled by the deb marker in an AppImage or by an inherited environment', () => {
    expect(packageKind('linux', mounted, '/tmp/.mount_App/app', 'deb')).toBe('appimage');
    expect(packageKind('linux', mounted, '/opt/App/app', 'deb')).toBe('deb');
    expect(packageKind('linux', mounted, '/tmp/.mount_Application/app', undefined)).toBeUndefined();
  });

  it('leaves unpacked and unknown packages alone', () => {
    expect(packageKind('linux', {}, '/opt/App/app', undefined)).toBeUndefined();
    expect(packageKind('freebsd', {}, '/opt/App/app', undefined)).toBeUndefined();
  });
});

describe('update routes', () => {
  const cleanup: Array<() => Promise<unknown>> = [];
  afterEach(async () => {
    for (const close of cleanup.splice(0)) await close();
  });
  async function app(updates?: UpdateService) {
    const instance = await createApp({ databasePath: ':memory:', ...(updates ? { updates } : {}) });
    cleanup.push(() => instance.close());
    return instance;
  }
  const headers = { 'x-requested-with': 'sleep-cycle-reader' };

  it('reports that the web server does not update itself', async () => {
    const web = await app();
    expect((await web.inject('/api/updates')).json()).toEqual({ supported: false });
    const refused = await web.inject({ method: 'POST', url: '/api/updates/check', headers });
    expect(refused.statusCode).toBe(409);
  });

  it('starts known steps, only for the interface', async () => {
    const { service, updater } = setup();
    const desktop = await app(service);
    const post = (action: string, sent: Record<string, string> = headers) =>
      desktop.inject({ method: 'POST', url: `/api/updates/${action}`, headers: sent });
    expect((await post('check', {})).statusCode).toBe(403);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect((await post('unknown')).statusCode).toBe(404);
    expect((await post('install')).statusCode).toBe(409);
    const started = await post('check');
    expect(started.statusCode).toBe(200);
    expect(started.json()).toMatchObject({ supported: true, currentVersion: '0.1.0' });
  });
});
