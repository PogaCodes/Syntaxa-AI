const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("syntaxa", {
  getVersion: () => ipcRenderer.invoke("app:version"),
  getUpdateStatus: () => ipcRenderer.invoke("updater:status"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  downloadUpdate: () => ipcRenderer.invoke("updater:download"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("updater:status", listener);
    return () => ipcRenderer.removeListener("updater:status", listener);
  },
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (value) => ipcRenderer.invoke("settings:save", value),
  saveApiKey: (provider, key) => ipcRenderer.invoke("settings:key", provider, key),
  chat: (payload) => ipcRenderer.invoke("ai:chat", payload),
  attachFiles: () => ipcRenderer.invoke("chat:attach"),
  runAgent: (payload) => ipcRenderer.invoke("agent:run", payload),
  cancelAgent: () => ipcRenderer.invoke("agent:cancel"),
  onAgentEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("agent:event", listener);
    return () => ipcRenderer.removeListener("agent:event", listener);
  },
  captureScreen: () => ipcRenderer.invoke("screen:capture"),
  openProject: () => ipcRenderer.invoke("project:open"),
  createProject: (name) => ipcRenderer.invoke("project:create", name),
  renameProject: (root, name) => ipcRenderer.invoke("project:rename", root, name),
  trashProject: (root) => ipcRenderer.invoke("project:trash", root),
  listFiles: (root) => ipcRenderer.invoke("project:list", root),
  readFile: (root, file) => ipcRenderer.invoke("project:read", root, file),
  writeFile: (root, file, content) => ipcRenderer.invoke("project:write", root, file, content),
  runCommand: (root, shell, command) => ipcRenderer.invoke("terminal:run", root, shell, command)
});