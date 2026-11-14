import { app, BrowserWindow, dialog, nativeTheme } from 'electron';
import * as path from 'node:path';
import { Store } from './store';
import { registerIpc } from './ipc';
import { resolveTheme } from '../shared/theme';
import { ThemeSetting } from '../shared/types';

const LIGHT_BACKGROUND = '#f5f6f8';
const DARK_BACKGROUND = '#15171c';

/**
 * The data directory comes from FAMILY_GROSS_DATA_DIR (tests) or userData (normal run).
 * A relative or empty override would point the app at an arbitrary folder, so it is rejected.
 */
function dataDir(): string {
  const override = process.env.FAMILY_GROSS_DATA_DIR;
  if (override === undefined || override.trim() === '') return app.getPath('userData');
  if (!path.isAbsolute(override)) {
    console.error(`FAMILY_GROSS_DATA_DIR must be an absolute path, got "${override}"; using userData instead`);
    return app.getPath('userData');
  }
  return override;
}

function backgroundFor(theme: ThemeSetting): string {
  return resolveTheme(theme, nativeTheme.shouldUseDarkColors) === 'dark' ? DARK_BACKGROUND : LIGHT_BACKGROUND;
}

function createWindow(store: Store, theme: ThemeSetting): BrowserWindow {
  const window = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 880,
    minHeight: 560,
    backgroundColor: backgroundFor(theme),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.once('ready-to-show', () => window.show());
  void window
    .loadFile(path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html'))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox('FamilyGross не запустился', `Не удалось загрузить интерфейс:\n${message}`);
      app.quit();
    });

  window.on('closed', () => {
    if (BrowserWindow.getAllWindows().length === 0 && process.platform !== 'darwin') {
      app.quit();
    }
  });

  return window;
}

function reportFatal(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error('FamilyGross failed to start:', message);
  dialog.showErrorBox('FamilyGross не запустился', message);
  app.quit();
}

function main(): void {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });

  void app
    .whenReady()
    .then(() => {
      const store = new Store(dataDir());
      const state = store.load();
      nativeTheme.themeSource = state.state.settings.theme;

      registerIpc(store, {
        onThemeChange: (theme) => {
          nativeTheme.themeSource = theme;
          for (const window of BrowserWindow.getAllWindows()) {
            window.setBackgroundColor(backgroundFor(theme));
          }
        }
      });

      // The OS theme can change while the app is open; 'system' must follow it.
      nativeTheme.on('updated', () => {
        const theme = store.load().state.settings.theme;
        for (const window of BrowserWindow.getAllWindows()) {
          window.setBackgroundColor(backgroundFor(theme));
        }
      });

      createWindow(store, state.state.settings.theme);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createWindow(store, store.load().state.settings.theme);
        }
      });
    })
    .catch(reportFatal);
}

main();
