# Itekadeck for Android (.apk)

A small Android app (about 50 KB) that opens Itekadeck full-screen. Offline use,
saved pages and offline sales come from the web app itself, so a new website
release reaches the app without a new APK. The app adds what a phone needs:

- Excel and PDF downloads go to the phone's **Downloads** folder.
- Photo uploads (products, proof of payment) open the camera or gallery.
- Print buttons and offline receipts use Android printing (or "Save as PDF").
- Phone numbers, WhatsApp, email and other websites open in their own apps.
- The back button goes back a page.

Works on Android 7 (2016) and newer.

## Install on a phone

1. Send `Itekadeck-<version>.apk` to the phone (WhatsApp, email, USB or a download link).
2. Open it. Android asks to allow installs from that app (Chrome, Files or WhatsApp): allow it once.
3. Tap **Install**, then **Open**. Sign in once with internet.

## Change the address

Edit `app_url` in `res/values/strings.xml` (for example `https://itekadeck.rw/dashboard`),
raise `VERSION_NAME`/`VERSION_CODE` in `build.sh` and `BuildInfo.java`, and build again.

## Build

Needs Ubuntu or Debian (or WSL on Windows):

```
sudo apt-get install android-sdk-platform-23 aapt dalvik-exchange apksigner zipalign openjdk-17-jdk-headless
KEYSTORE=/path/itekadeck-release.jks KEYSTORE_PASS='…' ./build.sh
```

The APK appears in `dist/`. **Always sign with the same keystore**: Android refuses to
update an app signed with a different key. Keep the keystore and its password private
and backed up; never put them in Git.

## iPhone and iPad

Apple doesn't allow installing app files from outside the App Store. Open Itekadeck in
Safari → Share → **Add to Home Screen**: it gets its own icon and works offline the same way.
