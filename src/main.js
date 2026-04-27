const path = require('path');
const { execFile } = require('child_process');
const { app, BrowserWindow, Menu, Tray, dialog, nativeImage, ipcMain, screen, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { ConfigStore } = require('./config-store');

let configStore;
let managerWindow = null;
let trayIcon = null;
let trayMenu = null;
let lastTrayMenuPosition = null;
let isQuitting = false;

const widgetWindows = new Map();
const widgetSettingsWindows = new Map();
const widgetAuthWindows = new Map();
const closingForDelete = new Set();
const editingWidgetWindows = new WeakSet();
const authWindowContents = new WeakSet();
const configuredWidgetSessions = new WeakSet();
const dragStateByWindow = new WeakMap();
const bottomWidgetTimers = new WeakMap();
const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');

function setupAutoUpdate() {
  if (!app.isPackaged) {
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.on('error', (error) => {
    console.error('[autoUpdater] error', error);
  });

  autoUpdater.on('update-available', (info) => {
    console.info(`[autoUpdater] update available: ${info.version}`);
  });

  autoUpdater.on('update-not-available', (info) => {
    console.info(`[autoUpdater] update not available: ${info.version}`);
  });

  autoUpdater.on('update-downloaded', async (info) => {
    const result = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Перезапустить и обновить', 'Позже'],
      defaultId: 0,
      cancelId: 1,
      message: `Доступно обновление ViJet ${info.version}. Перезапустить сейчас?`
    });

    if (result.response === 0) {
      autoUpdater.quitAndInstall();
    }
  });

  autoUpdater.checkForUpdatesAndNotify().catch((error) => {
    console.error('[autoUpdater] check failed', error);
  });
}

function rendererPath(fileName) {
  return path.join(__dirname, 'renderer', fileName);
}

function windowIconOptions() {
  const icon = nativeImage.createFromPath(iconPath);
  return icon.isEmpty() ? {} : { icon };
}

function getTrayIcon() {
  const icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    return icon;
  }

  return icon.resize({
    width: process.platform === 'darwin' ? 18 : 16,
    height: process.platform === 'darwin' ? 18 : 16
  });
}

function getWidgetPartition(id) {
  return `persist:vijet-${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function isHttpUrl(url) {
  return /^https?:\/\//i.test(url || '');
}

function getBrowserLikeUserAgent() {
  return session.defaultSession.getUserAgent()
    .replace(/\sElectron\/[^\s]+/g, '')
    .replace(/\sViJet\/[^\s]+/g, '');
}

function getUrlOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function setupWebContentsWindowOpenHandling() {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (!isHttpUrl(url)) {
        return { action: 'deny' };
      }

      if (contents.getType() === 'webview' || authWindowContents.has(contents)) {
        setImmediate(() => {
          if (!contents.isDestroyed()) {
            contents.loadURL(url).catch((error) => {
              console.error(`[webview] unable to open popup URL: ${error.message}`);
            });
          }
        });
      } else {
        shell.openExternal(url);
      }

      return { action: 'deny' };
    });
  });
}

function configureWidgetSession(id) {
  const widgetSession = session.fromPartition(getWidgetPartition(id));
  if (configuredWidgetSessions.has(widgetSession)) {
    return;
  }

  configuredWidgetSessions.add(widgetSession);

  widgetSession.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'clipboard-sanitized-write';
  });

  widgetSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });
}

function getAutoLaunchOptions() {
  if (app.isPackaged) {
    return {};
  }

  return {
    path: process.execPath,
    args: [app.getAppPath()]
  };
}

function setAutoLaunch(enabled) {
  if (process.platform !== 'win32') {
    return false;
  }

  app.setLoginItemSettings({
    ...getAutoLaunchOptions(),
    openAtLogin: Boolean(enabled)
  });

  return app.getLoginItemSettings(getAutoLaunchOptions()).openAtLogin;
}

function showManagerWindow() {
  if (!managerWindow || managerWindow.isDestroyed()) {
    createManagerWindow({ show: true });
    return;
  }

  if (managerWindow.isMinimized()) {
    managerWindow.restore();
  }

  managerWindow.show();
  managerWindow.focus();
}

function showAllVisibleWidgets() {
  if (!configStore) {
    return;
  }

  for (const widget of configStore.getSnapshot().widgets) {
    if (!widget.visible) {
      continue;
    }

    const win = createWidgetWindow(widget);
    win.show();
  }
}

function showWidgetById(id) {
  const widget = configStore.updateWidget(id, { visible: true });
  const win = createWidgetWindow(widget);
  win.show();
  win.focus();
  sendManagerUpdate();
  updateTrayMenu();
  return widget;
}

function hideWidgetById(id) {
  const win = widgetWindows.get(id);
  const settingsWin = widgetSettingsWindows.get(id);
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.close();
  }

  if (win && !win.isDestroyed() && !win.isMinimized()) {
    captureBounds(id, win);
  }

  const widget = configStore.updateWidget(id, { visible: false });
  if (win && !win.isDestroyed()) {
    win.close();
  }

  sendManagerUpdate();
  updateTrayMenu();
  return widget;
}

function reopenTrayMenuSoon(position = lastTrayMenuPosition) {
  if (!trayIcon) {
    return;
  }

  setTimeout(() => {
    const menu = updateTrayMenu();
    trayIcon.popUpContextMenu(menu, position || screen.getCursorScreenPoint());
  }, 80);
}

function toggleWidgetFromTray(id) {
  const reopenPosition = lastTrayMenuPosition || screen.getCursorScreenPoint();
  const widget = configStore.getWidget(id);
  if (!widget) {
    updateTrayMenu();
    return;
  }

  if (widget.visible) {
    hideWidgetById(id);
  } else {
    showWidgetById(id);
  }

  reopenTrayMenuSoon(reopenPosition);
}

function shortMenuLabel(value) {
  const text = String(value || '').trim() || 'Без названия';
  return text.length > 64 ? `${text.slice(0, 61)}...` : text;
}

function updateTrayMenu() {
  if (!trayIcon) {
    return null;
  }

  const widgets = configStore?.getSnapshot().widgets || [];
  const widgetItems = widgets.length
    ? widgets.map((widget) => ({
      label: `${widget.visible ? '● ' : '○ '}${shortMenuLabel(widget.name)}`,
      toolTip: widget.url,
      click: () => toggleWidgetFromTray(widget.id)
    }))
    : [{
      label: 'Нет виджетов',
      enabled: false
    }];

  trayMenu = Menu.buildFromTemplate([
    {
      label: 'Открыть ViJet',
      click: showManagerWindow
    },
    {
      label: 'Показать открытые виджеты',
      click: showAllVisibleWidgets,
      enabled: widgets.some((widget) => widget.visible)
    },
    { type: 'separator' },
    {
      label: 'Виджеты',
      enabled: false
    },
    ...widgetItems,
    { type: 'separator' },
    {
      label: 'Выйти',
      click: () => {
        app.quit();
      }
    }
  ]);
  trayIcon.setContextMenu(trayMenu);
  return trayMenu;
}

function createTray() {
  if (trayIcon) {
    return trayIcon;
  }

  trayIcon = new Tray(getTrayIcon());
  trayIcon.setToolTip('ViJet');
  updateTrayMenu();

  trayIcon.on('click', showManagerWindow);
  trayIcon.on('double-click', showManagerWindow);
  trayIcon.on('right-click', () => {
    lastTrayMenuPosition = screen.getCursorScreenPoint();
  });

  return trayIcon;
}

function sendManagerUpdate() {
  if (managerWindow && !managerWindow.isDestroyed()) {
    managerWindow.webContents.send('widgets:changed', configStore.getSnapshot());
  }
}

function sendWidgetUpdate(widget) {
  const win = widgetWindows.get(widget.id);
  if (win && !win.isDestroyed()) {
    win.webContents.send('widget:updated', widget);
  }
}

function captureBounds(id, win) {
  const widget = configStore.getWidget(id);
  if (!widget || win.isDestroyed()) {
    return;
  }

  const [posX, posY] = win.getPosition();
  const [width, height] = win.getSize();
  configStore.updateWidget(id, { posX, posY, width, height });
  sendManagerUpdate();
}

function getWindowHandleDecimal(win) {
  const handle = win.getNativeWindowHandle();
  if (handle.length >= 8) {
    return handle.readBigUInt64LE(0).toString();
  }
  return BigInt(handle.readUInt32LE(0)).toString();
}

function moveWindowToBottomNative(win) {
  if (process.platform !== 'win32') {
    return false;
  }

  const hwnd = getWindowHandleDecimal(win);
  const command = `
    Add-Type -Namespace ViJetNative -Name User32 -MemberDefinition @'
      [System.Runtime.InteropServices.DllImport("user32.dll")]
      public static extern bool SetWindowPos(System.IntPtr hWnd, System.IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
'@;
    [ViJetNative.User32]::SetWindowPos([System.IntPtr]::new([Int64]${hwnd}), [System.IntPtr]::new(1), 0, 0, 0, 0, 0x0213) | Out-Null
  `;

  execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {
    windowsHide: true,
    timeout: 3000
  }, () => {});

  return true;
}

function pushWindowUnder(win) {
  if (!win || win.isDestroyed() || editingWidgetWindows.has(win)) {
    return;
  }

  if (!moveWindowToBottomNative(win)) {
    try {
      win.blur();
    } catch {
      // Best effort fallback for non-Windows platforms.
    }
  }
}

function setAlwaysOnBottom(win, enabled) {
  clearInterval(bottomWidgetTimers.get(win));
  bottomWidgetTimers.delete(win);

  if (!enabled || win.isDestroyed()) {
    return;
  }

  pushWindowUnder(win);
  bottomWidgetTimers.set(win, setInterval(() => pushWindowUnder(win), 4000));
}

function applyWidgetWindowState(win, widget) {
  win.setAlwaysOnTop(Boolean(widget.alwaysOnTop) && !widget.alwaysOnBottom);
  setAlwaysOnBottom(win, Boolean(widget.alwaysOnBottom));
  win.setSkipTaskbar(!editingWidgetWindows.has(win));
  win.setResizable(editingWidgetWindows.has(win));
  win.setOpacity(Number(widget.opacity || 1));
  win.setTitle(`ViJet - ${widget.name}`);

  if (!win.isDestroyed()) {
    win.setBounds({
      x: widget.posX,
      y: widget.posY,
      width: widget.width,
      height: widget.height
    });
  }
}

function setWidgetEditingWindowState(id, isEditing) {
  const win = widgetWindows.get(id);
  if (!win || win.isDestroyed()) {
    return false;
  }

  if (isEditing) {
    editingWidgetWindows.add(win);
  } else {
    editingWidgetWindows.delete(win);
  }

  win.setSkipTaskbar(!isEditing);
  win.setResizable(isEditing);
  if (!isEditing && configStore.getWidget(id)?.alwaysOnBottom) {
    setTimeout(() => pushWindowUnder(win), 80);
  }
  return true;
}

function createWidgetSettingsWindow(id) {
  const existing = widgetSettingsWindows.get(id);
  if (existing && !existing.isDestroyed()) {
    setWidgetEditingWindowState(id, true);
    const widgetWindow = widgetWindows.get(id);
    if (widgetWindow && !widgetWindow.isDestroyed()) {
      widgetWindow.webContents.send('widget:external-settings-opened');
    }
    existing.show();
    existing.focus();
    return existing;
  }

  const widget = configStore.getWidget(id);
  if (!widget) {
    throw new Error('Виджет не найден');
  }

  const parent = widgetWindows.get(id);
  const win = new BrowserWindow({
    ...windowIconOptions(),
    width: 460,
    height: 720,
    minWidth: 360,
    minHeight: 480,
    autoHideMenuBar: true,
    title: `Параметры - ${widget.name}`,
    show: false,
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  widgetSettingsWindows.set(id, win);
  setWidgetEditingWindowState(id, true);
  if (parent && !parent.isDestroyed()) {
    parent.webContents.send('widget:external-settings-opened');
    if (parent.webContents.isLoading()) {
      parent.webContents.once('did-finish-load', () => {
        if (!parent.isDestroyed()) {
          parent.webContents.send('widget:external-settings-opened');
        }
      });
    }
  }

  win.loadFile(rendererPath('widget-settings.html'), { query: { id } });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    widgetSettingsWindows.delete(id);
    setWidgetEditingWindowState(id, false);

    const widgetWindow = widgetWindows.get(id);
    if (widgetWindow && !widgetWindow.isDestroyed()) {
      widgetWindow.webContents.send('widget:external-settings-closed');
    }
  });

  return win;
}

function openWidgetAuthWindow(id, url) {
  if (!isHttpUrl(url)) {
    throw new Error('Некорректный URL авторизации');
  }

  const widget = configStore.getWidget(id);
  if (!widget) {
    throw new Error('Виджет не найден');
  }

  const existing = widgetAuthWindows.get(id);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    existing.loadURL(url, { userAgent: getBrowserLikeUserAgent() }).catch((error) => {
      console.error(`[auth] unable to load URL: ${error.message}`);
    });
    return true;
  }

  configureWidgetSession(id);

  const parent = widgetWindows.get(id);
  const win = new BrowserWindow({
    ...windowIconOptions(),
    width: 980,
    height: 760,
    minWidth: 560,
    minHeight: 520,
    autoHideMenuBar: true,
    title: `Авторизация - ${widget.name}`,
    show: false,
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    webPreferences: {
      partition: getWidgetPartition(id),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const widgetOrigin = getUrlOrigin(widget.url);
  let closeTimer = null;

  const completeIfReturnedToWidget = (nextUrl) => {
    if (!widgetOrigin || getUrlOrigin(nextUrl) !== widgetOrigin) {
      return;
    }

    const updated = configStore.updateWidget(id, { currentUrl: nextUrl });
    sendWidgetUpdate(updated);
    sendManagerUpdate();

    const widgetWindow = widgetWindows.get(id);
    if (widgetWindow && !widgetWindow.isDestroyed()) {
      widgetWindow.webContents.send('widget:command', {
        command: 'navigate',
        payload: { url: nextUrl }
      });
    }

    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!win.isDestroyed()) {
        win.close();
      }
    }, 900);
  };

  widgetAuthWindows.set(id, win);
  authWindowContents.add(win.webContents);
  win.webContents.setUserAgent(getBrowserLikeUserAgent());

  win.webContents.on('did-navigate', (_event, nextUrl) => completeIfReturnedToWidget(nextUrl));
  win.webContents.on('did-redirect-navigation', (_event, nextUrl) => completeIfReturnedToWidget(nextUrl));
  win.webContents.on('did-navigate-in-page', (_event, nextUrl) => completeIfReturnedToWidget(nextUrl));

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    clearTimeout(closeTimer);
    widgetAuthWindows.delete(id);
  });

  win.loadURL(url, { userAgent: getBrowserLikeUserAgent() }).catch((error) => {
    console.error(`[auth] unable to load URL: ${error.message}`);
  });

  return true;
}

function createWidgetWindow(widget) {
  configureWidgetSession(widget.id);

  const existing = widgetWindows.get(widget.id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) {
      existing.restore();
    }
    existing.show();
    existing.focus();
    return existing;
  }

  const win = new BrowserWindow({
    ...windowIconOptions(),
    x: widget.posX,
    y: widget.posY,
    width: widget.width,
    height: widget.height,
    minWidth: 260,
    minHeight: 220,
    autoHideMenuBar: true,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    transparent: true,
    backgroundColor: '#00000000',
    show: false,
    title: `ViJet - ${widget.name}`,
    alwaysOnTop: widget.alwaysOnTop && !widget.alwaysOnBottom,
    opacity: widget.opacity,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true
    }
  });

  widgetWindows.set(widget.id, win);
  win.setSkipTaskbar(true);

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  win.loadFile(rendererPath('widget.html'), { query: { id: widget.id } });

  win.once('ready-to-show', () => {
    if (widget.visible) {
      win.show();
      setAlwaysOnBottom(win, Boolean(widget.alwaysOnBottom));
    }
  });

  win.on('move', () => captureBounds(widget.id, win));
  win.on('resize', () => captureBounds(widget.id, win));
  win.on('close', () => {
    if (!win.isMinimized()) {
      captureBounds(widget.id, win);
    }
  });
  win.on('focus', () => {
    if (configStore.getWidget(widget.id)?.alwaysOnBottom) {
      setTimeout(() => pushWindowUnder(win), 80);
    }
  });

  win.on('closed', () => {
    setAlwaysOnBottom(win, false);
    widgetWindows.delete(widget.id);
    if (isQuitting || closingForDelete.has(widget.id)) {
      closingForDelete.delete(widget.id);
      return;
    }

    const current = configStore.getWidget(widget.id);
    if (current) {
      configStore.updateWidget(widget.id, { visible: false });
      sendManagerUpdate();
    }
  });

  return win;
}

function createManagerWindow(options = {}) {
  const shouldShow = options.show ?? false;

  managerWindow = new BrowserWindow({
    ...windowIconOptions(),
    width: 1040,
    height: 720,
    minWidth: 760,
    minHeight: 540,
    autoHideMenuBar: true,
    show: false,
    title: 'ViJet - Диспетчер виджетов',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  managerWindow.loadFile(rendererPath('manager.html'));
  if (shouldShow) {
    managerWindow.once('ready-to-show', () => {
      if (!managerWindow || managerWindow.isDestroyed()) {
        return;
      }

      managerWindow.show();
      managerWindow.focus();
    });
  }
  managerWindow.on('close', (event) => {
    if (isQuitting) {
      return;
    }

    event.preventDefault();
    managerWindow.hide();
  });
  managerWindow.on('closed', () => {
    managerWindow = null;
  });
}

async function bootstrap() {
  app.setName('ViJet');
  app.setAppUserModelId('com.vijet.desktop');
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setIcon(iconPath);
  }

  Menu.setApplicationMenu(null);
  setupWebContentsWindowOpenHandling();
  createTray();

  configStore = new ConfigStore(app.getPath('userData'));
  await configStore.load();
  setAutoLaunch(Boolean(configStore.getSnapshot().settings.autoLaunch));
  updateTrayMenu();
  setupAutoUpdate();

  createManagerWindow({ show: false });

  for (const widget of configStore.getSnapshot().widgets) {
    if (widget.visible) {
      createWidgetWindow(widget);
    }
  }
}

app.whenReady().then(bootstrap);

app.on('before-quit', async (event) => {
  if (isQuitting) {
    return;
  }

  event.preventDefault();
  isQuitting = true;

  for (const [id, win] of widgetWindows) {
    if (!win.isDestroyed()) {
      captureBounds(id, win);
    }
  }

  await configStore.saveNow();
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});

app.on('activate', () => {
  showManagerWindow();
});

ipcMain.handle('app:get-state', () => {
  return {
    ...configStore.getSnapshot(),
    autoLaunchAvailable: process.platform === 'win32',
    autoLaunchEnabled: process.platform === 'win32'
      ? app.getLoginItemSettings(getAutoLaunchOptions()).openAtLogin
      : false,
    configPath: configStore.filePath
  };
});

ipcMain.handle('app:set-auto-launch', (_event, enabled) => {
  const autoLaunch = setAutoLaunch(enabled);
  configStore.updateSettings({ autoLaunch });
  sendManagerUpdate();
  return {
    autoLaunchAvailable: process.platform === 'win32',
    autoLaunchEnabled: autoLaunch,
    settings: { ...configStore.getSnapshot().settings }
  };
});

ipcMain.handle('widgets:get', (_event, id) => {
  const widget = configStore.getWidget(id);
  if (!widget) {
    throw new Error('Виджет не найден');
  }
  return widget;
});

ipcMain.handle('widgets:create', (_event, input) => {
  const widget = configStore.createWidget(input);
  if (widget.visible) {
    createWidgetWindow(widget);
  }
  sendManagerUpdate();
  updateTrayMenu();
  return widget;
});

ipcMain.handle('widgets:update', (_event, id, patch) => {
  const widget = configStore.updateWidget(id, patch);
  const win = widgetWindows.get(id);

  if (win && !win.isDestroyed()) {
    applyWidgetWindowState(win, widget);
  } else if (widget.visible) {
    createWidgetWindow(widget);
  }

  sendWidgetUpdate(widget);
  sendManagerUpdate();
  if (Object.hasOwn(patch, 'name') || Object.hasOwn(patch, 'visible')) {
    updateTrayMenu();
  }
  return widget;
});

ipcMain.handle('widgets:delete', (_event, id) => {
  const win = widgetWindows.get(id);
  const settingsWin = widgetSettingsWindows.get(id);
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.close();
  }
  closingForDelete.add(id);
  if (win && !win.isDestroyed()) {
    win.close();
  }
  configStore.deleteWidget(id);
  sendManagerUpdate();
  updateTrayMenu();
  return true;
});

ipcMain.handle('widgets:show', (_event, id) => {
  return showWidgetById(id);
});

ipcMain.handle('widgets:hide', (_event, id) => {
  return hideWidgetById(id);
});

ipcMain.handle('widgets:open-external', (_event, url) => {
  return shell.openExternal(url);
});

ipcMain.handle('widgets:open-auth', (_event, id, url) => {
  return openWidgetAuthWindow(id, url);
});

ipcMain.handle('windows:minimize-widget', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize();
});

ipcMain.handle('windows:set-widget-editing', (event, isEditing) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) {
    return false;
  }

  const entry = Array.from(widgetWindows.entries()).find(([, widgetWin]) => widgetWin === win);
  return entry ? setWidgetEditingWindowState(entry[0], Boolean(isEditing)) : false;
});

ipcMain.handle('windows:open-widget-settings', (_event, id) => {
  const widget = configStore.getWidget(id);
  if (!widget) {
    throw new Error('Виджет не найден');
  }

  const widgetWin = createWidgetWindow(widget);
  setWidgetEditingWindowState(id, true);
  if (widgetWin && !widgetWin.isDestroyed()) {
    widgetWin.webContents.send('widget:external-settings-opened');
  }

  showManagerWindow();
  const sendOpenRequest = () => {
    if (managerWindow && !managerWindow.isDestroyed()) {
      managerWindow.webContents.send('manager:open-widget-settings', { id });
    }
  };

  if (managerWindow.webContents.isLoading()) {
    managerWindow.webContents.once('did-finish-load', sendOpenRequest);
  } else {
    sendOpenRequest();
  }

  return true;
});

ipcMain.handle('windows:close-widget-settings', (_event, id) => {
  const win = widgetSettingsWindows.get(id);
  if (win && !win.isDestroyed()) {
    win.close();
  }

  setWidgetEditingWindowState(id, false);
  const widgetWin = widgetWindows.get(id);
  if (widgetWin && !widgetWin.isDestroyed()) {
    widgetWin.webContents.send('widget:external-settings-closed');
  }

  return true;
});

ipcMain.handle('widgets:command', (_event, id, command, payload) => {
  const win = widgetWindows.get(id);
  if (!win || win.isDestroyed()) {
    return false;
  }

  win.webContents.send('widget:command', { command, payload });
  return true;
});

ipcMain.handle('windows:begin-widget-drag', (event, point) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) {
    return false;
  }

  dragStateByWindow.set(win, {
    startX: Number(point?.screenX) || 0,
    startY: Number(point?.screenY) || 0,
    bounds: win.getBounds()
  });

  return true;
});

ipcMain.handle('windows:drag-widget', (event, point) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) {
    return false;
  }

  const state = dragStateByWindow.get(win);
  if (!state) {
    return false;
  }

  const nextX = Math.round(state.bounds.x + (Number(point?.screenX) || 0) - state.startX);
  const nextY = Math.round(state.bounds.y + (Number(point?.screenY) || 0) - state.startY);
  win.setPosition(nextX, nextY, false);
  return true;
});

ipcMain.handle('windows:end-widget-drag', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) {
    return false;
  }

  dragStateByWindow.delete(win);
  return true;
});
