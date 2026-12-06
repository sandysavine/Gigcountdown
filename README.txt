DRIVE COUNTDOWN — INSTALLATION

LOCAL ANDROID APP (experimental)
The Android project in the android folder builds an APK that opens the
existing interface in the phone's browser. The app runs a service bound only
to the phone's loopback address and saves earnings in its private app storage.
No web hosting or account is required. The browser's speech recognition may
use the internet and may send audio to the speech provider.

Open Drive Countdown on the phone and allow notifications if prompted. It
starts the local service and opens the browser. If the browser says that data
cannot be saved, reopen the Android app; the system may have stopped its
service. Use the Android app's Stop local service button when finished. Keep
the app installed: uninstalling it deletes its stored earnings.

Use Backup regularly and store the exported JSON somewhere safe outside the
app. Restore replaces all current data. To migrate from the earlier browser
version, export its JSON backup and restore it in the Android version. The
local data file is limited to 2 MB; failed saves are reported and not counted.
Only one browser tab should be used at a time; stale writes are rejected.

To build on Windows, install a JDK (17 or later) and Android SDK platform 36
and build tools 36.0.0, then run from the android folder:
  .\gradlew.bat assembleDebug
The test APK is android\app\build\outputs\apk\debug\app-debug.apk. It is
debug-signed, not a production release. The signing key stays on the build
computer; updates must use the same signing key. Never upload the key.

An APK can be attached to a GitHub Release, subject to the repository's
visibility. On the phone, download it from a trusted source and allow installs
from the downloading app if Android asks. Android developer verification or
other installation restrictions may apply by region and Android version.
Test installation, microphone permission, voice recognition, persistence
across service restarts, backup/restore, and fold/unfold on the actual phone
before relying on it. Use only while parked. No Uber account is connected.

ORIGINAL BROWSER-ONLY VERSION
1. Extract this ZIP. Create a public repository at https://github.com/new named drive-countdown.
2. Upload index.html, app.js, manifest.json, sw.js, icon-192.png and icon-512.png to the repository root (Add file > Upload files > Commit changes).
3. In Settings > Pages, choose Deploy from a branch, main, / (root), Save.
4. Once published, open the URL displayed in Settings > Pages in Chrome on Android.
5. Chrome menu > Install app or Add to Home screen. Grant microphone permission when requested.
Default goals: $200 daily and $1,000 weekly, both editable. Weeks begin Monday; days reset at local midnight. Voice recognition depends on browser and internet; keyboard dictation and manual entry are alternatives. Data is local to the browser/app; export backups regularly. No accounts or server database. Use only while parked. This package has not been tested on a physical Android device.
