import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { URL } from 'node:url';

interface DesktopServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

interface ServerBundle {
  startDesktopServer(options: {
    dataDir: string;
    port?: number;
  }): Promise<DesktopServer>;
}

// dist/main.js is emitted next to dist/server.cjs by the desktop build.
const serverBundle = require('./server.cjs') as ServerBundle;

let mainWindow: BrowserWindow | null = null;
let server: DesktopServer | null = null;
let serverStarting: Promise<DesktopServer> | null = null;
let serverClosing: Promise<void> | null = null;
let creatingWindow = false;
let quitAfterServerClose = false;

function isAllowedAppUrl(targetUrl: string, serverUrl: string): boolean {
  try {
    const target = new URL(targetUrl);
    const allowed = new URL(serverUrl);
    return (
      target.protocol === allowed.protocol &&
      target.hostname === '127.0.0.1' &&
      target.port === allowed.port
    );
  } catch {
    return false;
  }
}

function focusMainWindow(): void {
  if (mainWindow === null) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

async function ensureServer(): Promise<DesktopServer> {
  if (server !== null) {
    return server;
  }
  if (serverStarting === null) {
    const dataDir = join(app.getPath('userData'), 'localveil-data');
    serverStarting = serverBundle
      .startDesktopServer({ dataDir, port: 0 })
      .then((started) => {
        server = started;
        return started;
      })
      .finally(() => {
        serverStarting = null;
      });
  }
  return serverStarting;
}

function closeServer(): Promise<void> {
  if (serverClosing !== null) {
    return serverClosing;
  }
  const current = server;
  const starting = serverStarting;
  server = null;
  serverClosing = (async () => {
    if (current !== null) {
      try {
        await current.close();
      } catch (error) {
        console.error('LocalVeil failed to close its local server cleanly:', error);
      }
    }
    if (starting !== null) {
      try {
        const started = await starting;
        if (server === started) {
          server = null;
        }
        await started.close();
      } catch {
        // Startup failed, so there is no server handle to close.
      }
    }
  })().finally(() => {
    serverClosing = null;
  });
  return serverClosing;
}

async function createWindow(): Promise<void> {
  if (mainWindow !== null) {
    focusMainWindow();
    return;
  }
  if (creatingWindow) {
    return;
  }
  creatingWindow = true;
  try {
    let started: DesktopServer;
    try {
      started = await ensureServer();
    } catch (error) {
      console.error('LocalVeil failed to start its local server:', error);
      app.quit();
      return;
    }

    const window = new BrowserWindow({
      width: 1280,
      height: 900,
      show: false,
      autoHideMenuBar: true,
      icon: join(__dirname, 'icon.png'),
      title: 'LocalVeil',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    mainWindow = window;
    const appUrl = started.url;

    window.webContents.on('will-navigate', (event, targetUrl) => {
      if (!isAllowedAppUrl(targetUrl, appUrl)) {
        event.preventDefault();
      }
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.once('ready-to-show', () => {
      if (!window.isDestroyed()) {
        window.show();
      }
    });
    window.on('closed', () => {
      mainWindow = null;
      void closeServer();
    });
    try {
      await window.loadURL(appUrl);
    } catch (error) {
      console.error('LocalVeil failed to load its local workbench:', error);
      if (!window.isDestroyed()) {
        window.close();
      }
    }
  } finally {
    creatingWindow = false;
  }
}

function bootstrap(): void {
  app.on('second-instance', () => {
    if (!app.isReady()) {
      void app.whenReady().then(createWindow);
      return;
    }
    if (mainWindow !== null) {
      focusMainWindow();
    } else {
      void createWindow();
    }
  });

  app.on('before-quit', (event) => {
    if (server === null && serverStarting === null && serverClosing === null) {
      return;
    }
    event.preventDefault();
    if (!quitAfterServerClose) {
      quitAfterServerClose = true;
      void closeServer().finally(() => {
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });

  void app
    .whenReady()
    .then(createWindow)
    .catch((error: unknown) => {
      console.error('LocalVeil failed to initialize the desktop shell:', error);
      app.quit();
    });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  bootstrap();
}
