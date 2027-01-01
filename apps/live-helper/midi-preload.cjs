const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("liveMidi", {
  onOutput: (receive) =>
    ipcRenderer.on("live:midi-output", (_event, value) => receive(value)),
  send: (value) => ipcRenderer.send("live:midi", value),
});
