const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("liveVoice", {
  send: (value) => ipcRenderer.send("live:core-voice", value),
});
