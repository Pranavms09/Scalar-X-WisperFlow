# Otter Waiter · Flutter app

Native Android waiter app: same flow as `/w/` (tables, hold-to-speak, review once, send, live "ready" alerts), talking to the Otter Worker API.

- Server: `https://otter.pranavms4848.workers.dev` by default. Override at build time: `--dart-define=API_BASE=https://<your-otter-domain>`.
- Sign-in: email/password through the Firebase Auth REST API, using the public config from `/api/config`. No `google-services.json`. Google sign-in is not in the app yet. Server auth off = demo mode.
- Access: any signed-in user can take orders; if the Worker sets `WAITER_EMAILS`, only those emails.
- Voice: Android speech recognition (`speech_to_text`), languages hi-IN / en-IN / mr-IN. Typed input and sample sentences work without a mic.

## Build and install

```bash
cd mobile
flutter test
flutter build apk --release --split-per-abi
adb install -r build/app/outputs/flutter-apk/app-arm64-v8a-release.apk   # or send the APK to the phone
```

Release builds are signed with this machine's debug key: fine for sideloading, but a build from another machine will not install over this one (uninstall first).

Code: `lib/waiter.dart` (order logic, unit-tested), `lib/api.dart` (REST, socket, sign-in), `lib/main.dart` (screens).
