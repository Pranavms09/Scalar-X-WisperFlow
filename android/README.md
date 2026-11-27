# Otter Waiter · Android app

An installable APK for the waiter app. It is a Trusted Web Activity (TWA): a thin Android shell that opens the deployed `/w/` page in Chrome, full screen, so voice ordering (Chrome speech recognition) keeps working. The app logic stays on the server; there is no offline ordering.

Package `app.otter.waiter`, Android 7.0 (API 24) or newer. Generated with Bubblewrap 1.28.0 from `twa-manifest.json`.

## Build

1. Deploy Otter (`npm run deploy`) and note the domain, for example `otter.your-name.workers.dev`.
2. Run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File android\build-apk.ps1 -Domain otter.your-name.workers.dev
   ```

3. The signed APK is `android/otter-waiter.apk` (git-ignored). Send it to the phone and install it (allow "install unknown apps" for the app you open it with).

Needs Node, JDK 17 in `JAVA_HOME`, the Android SDK with build-tools 36.1.0, and `~/.bubblewrap/config.json` (run `npx @bubblewrap/cli doctor`).

## Signing key

The key is `%USERPROFILE%\.otter\otter-waiter.keystore`, with its password in `keystore.properties` next to it. It is never committed. Back up both: without them you cannot ship an update that installs over this app.

`public/.well-known/assetlinks.json` publishes the key's SHA-256 fingerprint. It must be live on the deployed domain, or the app shows a browser address bar at the top. If the key ever changes, update the fingerprint there.

## Why the script and not `bubblewrap build`

`bubblewrap build` fails on paths with spaces (it cannot start `gradlew.bat`) and on the newer Android SDK manager. `build-apk.ps1` runs the same steps itself: `bubblewrap update`, Gradle `assembleRelease`, `zipalign`, `apksigner`.
