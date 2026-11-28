# Otter Waiter · Android app

An installable APK for the waiter app. It is a Trusted Web Activity (TWA): a thin Android shell that opens the deployed `/w/` page in Chrome, full screen, so voice ordering (Chrome speech recognition) keeps working. The app logic stays on the server; there is no offline ordering.

Package `app.otter.waiter`, Android 7.0 (API 24) or newer. Generated with Bubblewrap 1.28.0 from `twa-manifest.json`.

## Backend domain (configure before building)

The APK has no backend URL of its own. It opens `https://<domain>/w/`, and the waiter app then talks to the Otter Worker on that same domain (`public/w/config.js`, `API_BASE = ''`). So the one production setting is the domain passed to the build.

- **Not configured yet.** `twa-manifest.json` holds the placeholder `set-your-otter-domain.invalid` (the `.invalid` name can never resolve), so an unconfigured build cannot reach any server.
- **Production:** the domain of the restaurant's own Otter Worker, the same one Kitchen and Billing use. It needs `public/.well-known/assetlinks.json` deployed there, that domain in Firebase Authorized domains. `WAITER_EMAILS` on the Worker is optional (unset = any signed-in user).
- **Local development:** no APK needed. Run `npm run dev` and open `http://localhost:8787/w/` in Chrome (on a phone over USB: `adb reverse tcp:8787 tcp:8787`, then the same URL).
- `set-host.mjs` refuses the placeholder, any `.invalid` name, and the retired test deployment.

## Build

1. Deploy Otter (`npm run deploy`) to the restaurant's Cloudflare account and note its domain.
2. Run, with that domain:

   ```powershell
   powershell -ExecutionPolicy Bypass -File android\build-apk.ps1 -Domain <your-otter-domain>
   ```

3. The signed APK is `android/otter-waiter.apk` (git-ignored). Send it to the phone and install it (allow "install unknown apps" for the app you open it with).

Needs Node, JDK 17 in `JAVA_HOME`, the Android SDK with build-tools 36.1.0, and `~/.bubblewrap/config.json` (run `npx @bubblewrap/cli doctor`).

## Signing key

The key is `%USERPROFILE%\.otter\otter-waiter.keystore`, with its password in `keystore.properties` next to it. It is never committed. Back up both: without them you cannot ship an update that installs over this app.

`public/.well-known/assetlinks.json` publishes the key's SHA-256 fingerprint. It must be live on the deployed domain, or the app shows a browser address bar at the top. If the key ever changes, update the fingerprint there.

## Why the script and not `bubblewrap build`

`bubblewrap build` fails on paths with spaces (it cannot start `gradlew.bat`) and on the newer Android SDK manager. `build-apk.ps1` runs the same steps itself: `bubblewrap update`, Gradle `assembleRelease`, `zipalign`, `apksigner`.
