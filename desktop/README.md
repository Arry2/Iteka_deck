# Itekadeck for Windows (.exe)

A small Windows program that opens the Itekadeck web app in its own window.
Offline use comes from the web app itself (its service worker), so the .exe
needs no update when you release a new version of the website: it always opens
the live site and keeps the last saved copy for offline use.

## Build the .exe

Needs Node.js 20+. On Windows, run in this folder:

```
npm install
npm run dist
```

The files appear in `dist/`:

- `Itekadeck-Portable-<version>.exe` runs without installing.
- `Itekadeck-Setup-<version>.exe` installs with Start-menu and desktop shortcuts
  (building the installer on Linux or Mac needs Wine; on Windows it just works).

## Point it at your own address

Change `appUrl` in `config.json` (for example to `https://itekadeck.rw/dashboard`)
and build again.

## Notes

- The program is not code-signed, so Windows SmartScreen shows "Windows protected
  your PC" the first time. Click **More info → Run anyway**. A code-signing
  certificate removes this warning.
- The first start needs internet (to sign in and save pages); after that it works
  offline like the installed web app.
