const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vijet', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('app:set-auto-launch', Boolean(enabled)),
  getWidget: (id) => ipcRenderer.invoke('widgets:get', id),
  createWidget: (input) => ipcRenderer.invoke('widgets:create', input),
  updateWidget: (id, patch) => ipcRenderer.invoke('widgets:update', id, patch),
  deleteWidget: (id) => ipcRenderer.invoke('widgets:delete', id),
  showWidget: (id) => ipcRenderer.invoke('widgets:show', id),
  hideWidget: (id) => ipcRenderer.invoke('widgets:hide', id),
  openExternal: (url) => ipcRenderer.invoke('widgets:open-external', url),
  openWidgetAuth: (id, url) => ipcRenderer.invoke('widgets:open-auth', id, url),
  minimizeWidget: () => ipcRenderer.invoke('windows:minimize-widget'),
  setWidgetEditing: (isEditing) => ipcRenderer.invoke('windows:set-widget-editing', Boolean(isEditing)),
  openWidgetSettings: (id) => ipcRenderer.invoke('windows:open-widget-settings', id),
  closeWidgetSettings: (id) => ipcRenderer.invoke('windows:close-widget-settings', id),
  beginWidgetDrag: (point) => ipcRenderer.invoke('windows:begin-widget-drag', point),
  dragWidget: (point) => ipcRenderer.invoke('windows:drag-widget', point),
  endWidgetDrag: () => ipcRenderer.invoke('windows:end-widget-drag'),
  sendWidgetCommand: (id, command, payload) => ipcRenderer.invoke('widgets:command', id, command, payload),
  onWidgetsChanged: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('widgets:changed', listener);
    return () => ipcRenderer.removeListener('widgets:changed', listener);
  },
  onWidgetUpdated: (callback) => {
    const listener = (_event, widget) => callback(widget);
    ipcRenderer.on('widget:updated', listener);
    return () => ipcRenderer.removeListener('widget:updated', listener);
  },
  onWidgetCommand: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('widget:command', listener);
    return () => ipcRenderer.removeListener('widget:command', listener);
  },
  onOpenWidgetSettings: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('manager:open-widget-settings', listener);
    return () => ipcRenderer.removeListener('manager:open-widget-settings', listener);
  },
  onExternalSettingsOpened: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('widget:external-settings-opened', listener);
    return () => ipcRenderer.removeListener('widget:external-settings-opened', listener);
  },
  onExternalSettingsClosed: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('widget:external-settings-closed', listener);
    return () => ipcRenderer.removeListener('widget:external-settings-closed', listener);
  }
});
