const { contextBridge } = require("electron");

// Only the main process can add this renderer argument for the smoke launch.
if (process.argv.includes("--bigtop-electron-smoke")) {
  contextBridge.exposeInMainWorld("bigtopElectronSmoke", true);
}
