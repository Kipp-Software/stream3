const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("liveController", {
  send: (event, fields) =>
    ipcRenderer.send("live:core-controller", { event, fields }),
});
