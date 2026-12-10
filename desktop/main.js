// Itekadeck for Windows: a window around the Itekadeck web app.
// Offline use comes from the web app's own service worker, which Electron keeps
// in this app's private storage, so saved pages and offline sales survive restarts.
const { app, BrowserWindow, shell, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

const config = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
const APP_URL = process.env.ITEKADECK_URL || config.appUrl;
const ORIGIN = new URL(APP_URL).origin;

if (!app.requestSingleInstanceLock()) app.quit();

let win;
function create() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    title: "Itekadeck",
    backgroundColor: "#f8fafc",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  Menu.setApplicationMenu(null);
  // Lets the web app know it is already installed (hides "Install the app").
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} ItekadeckDesktop/${app.getVersion()}`);

  // Links to other sites open in the normal browser; receipts and invoices stay in the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === "about:blank" || url.startsWith(ORIGIN)) {
      return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 480, height: 720 } };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(ORIGIN) && !url.startsWith("file:")) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  // First start with no internet (nothing saved yet): show a local page with a retry button.
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) win.loadFile(path.join(__dirname, "offline.html"), { query: { url: url || APP_URL } });
  });
  win.loadURL(APP_URL);
}

app.on("second-instance", () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.whenReady().then(create);
app.on("window-all-closed", () => app.quit());
