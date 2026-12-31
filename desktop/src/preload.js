const { contextBridge, ipcRenderer, webUtils } = require('electron');
// The page can only call these named functions. It has no direct access to Node.
contextBridge.exposeInMainWorld('tinker', {
  call: (name, ...args) => ipcRenderer.invoke('call', name, ...args),
  send: (name, ...args) => ipcRenderer.send('send', name, ...args),
  on: (name, fn) => { ipcRenderer.on(name, (_e, ...args) => fn(...args)); },
  pathOf: file => webUtils.getPathForFile(file),
});
