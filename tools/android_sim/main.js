// A stand-in for the phone: a phone-sized window showing the Android web build, with a fake "ValkAndroid" bridge (preload.js).
// Used by tools/test_android.js. The page comes from a small local server (env SIM_URL).
const { app, BrowserWindow } = require("electron"), path = require("path");
app.commandLine.appendSwitch("no-sandbox");
app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 390, height: 800, useContentSize: true, webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: false, sandbox: false } });
  w.loadURL(process.env.SIM_URL);
});
