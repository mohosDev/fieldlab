const { contextBridge, ipcRenderer } = require('electron');

// The only bridge the activation page gets. The simulator itself needs nothing from here.
contextBridge.exposeInMainWorld('bud', {
  status: () => ipcRenderer.invoke('bud:status'),
  activate: (code) => ipcRenderer.invoke('bud:activate', code),
});
