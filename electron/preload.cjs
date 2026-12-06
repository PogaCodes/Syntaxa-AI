const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("syntaxa", {
  getVersion: () => ipcRenderer.invoke("app:version"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (value) => ipcRenderer.invoke("settings:save", value),
  saveApiKey: (provider, key) => ipcRenderer.invoke("settings:key", provider, key),
  getModelCatalog: () => ipcRenderer.invoke("models:get"),
  syncModelCatalog: () => ipcRenderer.invoke("models:sync"),
  onModelCatalogUpdate: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("models:updated", listener);
    return () => ipcRenderer.removeListener("models:updated", listener);
  },
  chat: (payload) => ipcRenderer.invoke("ai:chat", payload),
  runAgent: (payload) => ipcRenderer.invoke("agent:run", payload),
  cancelAgent: () => ipcRenderer.invoke("agent:cancel"),
  onAgentEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("agent:event", listener);
    return () => ipcRenderer.removeListener("agent:event", listener);
  },
  captureScreen: () => ipcRenderer.invoke("screen:capture"),
  openProject: () => ipcRenderer.invoke("project:open"),
  listFiles: (root) => ipcRenderer.invoke("project:list", root),
  readFile: (root, file) => ipcRenderer.invoke("project:read", root, file),
  writeFile: (root, file, content) => ipcRenderer.invoke("project:write", root, file, content),
  runCommand: (root, shell, command) => ipcRenderer.invoke("terminal:run", root, shell, command)
});