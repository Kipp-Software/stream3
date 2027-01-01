const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("liveCore", {
  receive: (callback) =>
    ipcRenderer.on("live:core-prompt", (_event, value) => callback(value)),
  submit: (value) => ipcRenderer.send("live:core-input", value),
});
