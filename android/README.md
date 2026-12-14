# PrayFirst Android Host

Native Android container (`com.prayfirst.android`) providing `window.PrayFirstNative` for PrayFirst Salah Lock.

## Toolchain Versions

- **Gradle**: `8.9`
- **Android Gradle Plugin (AGP)**: `8.7.2`
- **Kotlin**: `2.0.21`
- **Java Compatibility**: `17`
- **compileSdk**: `35`
- **targetSdk**: `35`
- **minSdk**: `26`

## Build & Test Commands

Run from the `android/` directory:

- **Native JVM Unit Tests**:
  ```bash
  ./gradlew test
  ```
- **Debug Build (physical Android phone or emulator)**:
  ```bash
  ./gradlew assembleDebug
  ```
  Debug builds package the compiled PrayFirst web app (`android/app/src/main/assets/web/`) and load `https://appassets.androidplatform.net/index.html` via `WebViewAssetLoader` so the APK runs reliably on any physical phone without `10.0.2.2` or an active preview server.
  To point a debug build at a live local dev server over LAN/ADB reverse instead:
  ```bash
  ./gradlew assembleDebug -PPRAYFIRST_DEBUG_WEB_URL=http://192.168.1.50:3000
  ```
- **Release Build**:
  ```bash
  ./gradlew assembleRelease
  ```
  Release builds enforce an HTTPS `PRAYFIRST_PROD_WEB_URL` (defaulting to the bundled `https://appassets.androidplatform.net/index.html` asset origin) and fail if `localhost`, `127.0.0.1`, `10.0.2.2`, or `http://` is used.

## Build Outputs

- **Debug APK**: `android/app/build/outputs/apk/debug/app-debug.apk`
- **Release APK**:
  - Unsigned (when signing is not configured): `android/app/build/outputs/apk/release/app-release-unsigned.apk`
  - Signed (when signing is configured): `android/app/build/outputs/apk/release/app-release.apk`
- **Release App Bundle (if running `./gradlew bundleRelease`)**:
  - `android/app/build/outputs/bundle/release/app-release.aab`

## Release Signing Configuration

Release signing is **NOT CONFIGURED** by default and no keystore or credentials are committed.
Before building a signed Play/production release, configure these values via environment variables or untracked `android/local.properties`:

```properties
PRAYFIRST_KEYSTORE_PATH=/path/to/prayfirst-release.jks
PRAYFIRST_KEYSTORE_PASSWORD=your_store_password
PRAYFIRST_KEY_ALIAS=prayfirst
PRAYFIRST_KEY_PASSWORD=your_key_password
```
