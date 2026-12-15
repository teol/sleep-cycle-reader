import { join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  protocol,
  session,
  type MenuItemConstructorOptions,
} from 'electron';
import { createApp } from '../server/app.js';
import { projectRoot } from '../server/config.js';
import { APP_ORIGIN, APP_SCHEME, createProtocolHandler, isAppUrl } from './protocol.js';
import { startupErrorMessage } from './startup-error.js';

const PRODUCT_NAME = 'Sleep Cycle Reader';
const developmentIcon = join(projectRoot, 'resources', 'icon.png');

// The interface draws its own title bar. Keep the height in sync with --header in src/app.css.
const TITLE_BAR_HEIGHT = 52;
const DARK = { color: '#171a38', symbolColor: '#eceefc' };
const LIGHT = { color: '#f2f3fb', symbolColor: '#191f4b' };

function titleBarOptions(): Electron.BrowserWindowConstructorOptions {
  if (process.platform === 'darwin')
    return {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 18, y: 19 },
      titleBarOverlay: { height: TITLE_BAR_HEIGHT },
    };
  if (process.platform === 'win32')
    return {
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        ...(nativeTheme.shouldUseDarkColors ? DARK : LIGHT),
        height: TITLE_BAR_HEIGHT,
      },
    };
  // Linux window managers differ too much: keep their own frame and menu bar.
  return {};
}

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
    backgroundColor: (nativeTheme.shouldUseDarkColors ? DARK : LIGHT).color,
    ...titleBarOptions(),
    ...(app.isPackaged ? {} : { icon: developmentIcon }),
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
  // The page publishes its theme through <meta name="theme-color">, including explicit choices
  // that differ from the system, so no privileged bridge is needed to color the native parts.
  window.webContents.on('did-change-theme-color', (_event, color) => {
    if (!color) return;
    const theme = color.toLowerCase().startsWith(DARK.color) ? DARK : LIGHT;
    window.setBackgroundColor(theme.color);
    if (process.platform === 'win32')
      window.setTitleBarOverlay({ ...theme, height: TITLE_BAR_HEIGHT });
  });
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

type Command = 'import' | 'search' | 'overview' | 'journal' | 'trends' | 'compare';

/** On macOS the menu outlives the window, so the page may still have to load. */
async function sendCommand(window: BrowserWindow, name: Command) {
  await window.webContents.executeJavaScript(
    `new Promise((resolve) => {
      if ('ready' in document.documentElement.dataset) resolve();
      else window.addEventListener('app-ready', () => resolve(), { once: true });
    })`,
  );
  // A file chooser only opens in response to a user gesture, which the menu click is. The gesture
  // expires quickly, so it is given only now.
  await window.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent('app-command', { detail: ${JSON.stringify(name)} })); undefined`,
    true,
  );
}

/** Menu commands reach the sandboxed page as a DOM event, handled in src/routes/+page.svelte. */
function command(label: string, accelerator: string, name: Command): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: () => {
      showWindow();
      // The window may close before the page is ready: the command then has nowhere to go.
      if (mainWindow) sendCommand(mainWindow, name).catch(() => {});
    },
  };
}

function installMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      {
        label: 'File',
        submenu: [
          command('Import Sleep Data…', 'CmdOrCtrl+O', 'import'),
          { type: 'separator' },
          { role: process.platform === 'darwin' ? 'close' : 'quit' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          command('Overview', 'CmdOrCtrl+1', 'overview'),
          command('Journal', 'CmdOrCtrl+2', 'journal'),
          command('Trends', 'CmdOrCtrl+3', 'trends'),
          command('Compare', 'CmdOrCtrl+4', 'compare'),
          { type: 'separator' },
          command('Search Nights', 'CmdOrCtrl+F', 'search'),
          { type: 'separator' },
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
  // Packaged applications get their icon from the installer; from source, Electron shows its own.
  if (!app.isPackaged) app.dock?.setIcon(developmentIcon);
  installMenu();
  createWindow();
  app.on('activate', showWindow);
  app.on('second-instance', showWindow);
}

app.setName(PRODUCT_NAME);
// Development builds may apply unreleased migrations, so they never open the installed
// application's database. A separate folder also gives them their own single-instance lock.
const profileName = app.isPackaged ? PRODUCT_NAME : `${PRODUCT_NAME} (development)`;
// Tests override this location to use a disposable profile instead of real sleep data.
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
  start().catch((error: unknown) => {
    dialog.showErrorBox(`Unable to start ${PRODUCT_NAME}`, startupErrorMessage(error));
    app.exit(1);
  });
} else {
  app.quit();
}
