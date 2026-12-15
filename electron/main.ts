import { join, resolve } from 'node:path';
import { app, BrowserWindow, dialog, Menu, protocol, session } from 'electron';
import { createApp } from '../server/app.js';
import { projectRoot } from '../server/config.js';
import { APP_ORIGIN, APP_SCHEME, createProtocolHandler, isAppUrl } from './protocol.js';

const PRODUCT_NAME = 'Sleep Cycle Reader';

let mainWindow: BrowserWindow | undefined;
let service: Awaited<ReturnType<typeof createApp>> | undefined;

function createWindow() {
  const window = new BrowserWindow({
    title: PRODUCT_NAME,
    width: 1280,
    height: 860,
    minWidth: 380,
    minHeight: 500,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Chromium would otherwise download dictionaries from a remote server.
      spellcheck: false,
    },
  });
  mainWindow = window;
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = undefined;
  });
  void window.loadURL(`${APP_ORIGIN}/`);
}

function showWindow() {
  if (!mainWindow) return createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function installMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'fileMenu' },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  );
}

async function start() {
  await app.whenReady();
  service = await createApp({
    databasePath: join(app.getPath('userData'), 'sleep.sqlite'),
    staticDir: resolve(projectRoot, 'build'),
  });
  protocol.handle(APP_SCHEME, createProtocolHandler(service));
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  installMenu();
  createWindow();
  app.on('activate', showWindow);
  app.on('second-instance', showWindow);
}

app.setName(PRODUCT_NAME);
// Tests override this location to use a disposable profile instead of real sleep data.
// Development builds may apply unreleased migrations, so they never open the installed
// application's database. A separate folder also gives them their own single-instance lock.
const profileName = app.isPackaged ? PRODUCT_NAME : `${PRODUCT_NAME} (development)`;
app.setPath(
  'userData',
  resolve(process.env.SLEEP_CYCLE_USER_DATA_DIR || join(app.getPath('appData'), profileName)),
);

// Must happen before Electron is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => {
    if (!isAppUrl(event.url)) event.preventDefault();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', (event) => {
  if (!service) return;
  // Closing the service also closes SQLite, which checkpoints its write-ahead log.
  event.preventDefault();
  const closing = service;
  service = undefined;
  // Windows are already closed here, and Electron ignores a second quit() after a prevented one.
  void closing.close().then(
    () => app.exit(0),
    () => app.exit(1),
  );
});

if (app.requestSingleInstanceLock()) {
  start().catch(() => {
    // Dependency errors may contain private paths, so keep the message generic.
    dialog.showErrorBox(
      `Unable to start ${PRODUCT_NAME}`,
      'The local sleep database could not be opened. Check that your disk is not full and that the application can write to its data folder, then try again.',
    );
    app.exit(1);
  });
} else {
  app.quit();
}
