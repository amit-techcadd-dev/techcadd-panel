# The techcadd Android app (APK)

The app is the panel itself, opened full screen (a Trusted Web Activity): staff and students sign in to the same app.
Every update to the website is in the app at once, so the APK is built only once (and again only to change its icon or name).

People get it from **https://admission.techcadd.com/app** (Get the app). Inside the panel: sidebar → **Get the app** / **Install app**.

## Without an APK (works today)

On Android, Chrome's **Install app** (the button on /app) makes a real installed app from the site: it is in the app
list, opens full screen and has the shortcuts (Dashboard, My HR, Tasks). Nothing to build.

## Making the APK (about 5 minutes, no Android tools needed)

1. Open **https://www.pwabuilder.com**, type `https://admission.techcadd.com` and press **Start**.
2. **Package for stores** → **Android** → **Generate package**. Use the settings in `twa-manifest.json` here:
   package ID `com.techcadd.panel`, app name `techcadd`, launcher name `techcadd`, theme / navigation colour `#10186a`,
   background `#ffffff`, start URL `/?source=app`, display `standalone`. Signing key: **New** (PWABuilder makes one).
3. Download the zip. **Keep `signing.keystore` and `signing-key-info.txt` safe** (a password manager): every later
   update of the APK must be signed with the same key, or phones refuse it.
4. Put the APK on the site: copy `techcadd.apk` (the "...-signed.apk" in the zip) to `public/downloads/techcadd.apk`
   and deploy - or upload it anywhere and set `ANDROID_APK_URL` on the server. /app then shows **Download APK**.
   Optional: `ANDROID_APK_VERSION=1.0.0` shows the version on the button.
5. Full screen without the address bar: in Coolify set
   `ANDROID_APP_SHA256` = the SHA-256 fingerprint from `signing-key-info.txt` (the `AA:BB:...` line; several keys
   separated by commas) and, if the package ID differs, `ANDROID_APP_PACKAGE`. Redeploy and check
   https://admission.techcadd.com/.well-known/assetlinks.json shows it.

Play Store later: upload the `.aab` from the same zip; add the Play Console's "App signing key" SHA-256 to
`ANDROID_APP_SHA256` too (comma separated).

## iPhone / iPad

No APK: Safari → Share → **Add to Home Screen** (explained on /app). It opens full screen like an app.
