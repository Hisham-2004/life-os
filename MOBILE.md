# LIFE OS on your phone

There are two ways to use LIFE OS on your phone. Both use the **same data** as your PC, because the phone talks to your LIFE OS server.

| | Installable web app (PWA) | Android app (APK) |
|---|---|---|
| Get it | Open your LIFE OS address in Chrome or Safari → **Install app** / **Add to Home Screen** | Download `LIFE-OS.apk` from your GitHub **Releases** page |
| Works on | Android and iPhone | Android 7+ |
| Needs | **HTTPS** to install properly (online server) | Any server address: your PC on Wi-Fi (http) or online (https) |
| Notifications | While the app is open | While the app is open (Android system notifications) |
| Voice input | Yes over HTTPS | No (Android WebView limitation); use your keyboard's mic button |

> Your phone needs to reach a running LIFE OS server, either **your PC on the same Wi-Fi** or **LIFE OS online**.

---

## Step 1: Choose where LIFE OS runs

### Option A: Your PC (free, home Wi-Fi only)
1. Double-click **`LIFE-OS.bat`**. Phone access on your Wi-Fi turns on automatically.
2. The window shows a line like `On your phone: http://192.168.0.105:8000`.
3. Or open **Settings → Connect your phone** on the PC to scan a QR code.
4. If Windows Firewall asks, click **Allow** (private networks).

This works only while the PC is on, LIFE OS is running, and the phone is on the same Wi-Fi.

### Option B: Online (works anywhere, recommended)
1. Push the project to GitHub (private repo is fine).
2. Sign up at [render.com](https://render.com) with GitHub, then go to **New → Blueprint** and pick your repository. It reads `render.yaml` and creates the web service and a PostgreSQL database.
3. When asked, paste your `ANTHROPIC_API_KEY` (and optionally `TAVILY_API_KEY`).
4. After the deploy finishes you get an address like `https://lifeos-xxxx.onrender.com`. Create your account there.

Render's free plan sleeps after inactivity, so the first visit after a break takes about a minute. Free databases have time and size limits, so check Render's pricing page, and use **Settings → Data & backup** regularly. Uploaded attachments aren't kept across redeploys on the free plan. For always-on use, upgrade the plan or use `docker-compose.yml` on any VPS (see `DEPLOYMENT.md`).

---

## Step 2a: Install the web app (PWA)
- **Android (Chrome):** open your LIFE OS address, then tap **Install app** (or ⋮ → **Add to Home screen**).
- **iPhone (Safari):** open the address, then tap **Share → Add to Home Screen**.

It opens full-screen with its own icon, bottom navigation and a quick-create button. Browsers allow installing only over **HTTPS** (Option B). Over home-Wi-Fi `http://` it still works in the browser, and "Add to Home screen" creates a shortcut.

## Step 2b: Install the Android app (APK)

### Get the APK (built automatically by GitHub)
This repository includes `.github/workflows/android-apk.yml`. Every time app code is pushed to `main`, GitHub builds the APK on its own servers and publishes it:

1. Push the project to GitHub (branch `main`).
2. Open the repo → **Actions** tab → **Build Android APK**. Wait about 5 minutes for the green tick. You can also click **Run workflow** to start it by hand.
3. Open the repo → **Releases** → latest **LIFE OS Android** → download **`LIFE-OS.apk`**. Do this on your phone, or send the file to it.

### Install
1. Open `LIFE-OS.apk` on the phone. Android asks to allow installs from your browser or Files app: tap **Settings → Allow from this source**, then go back.
2. Tap **Install**. If Play Protect warns about an unknown developer, tap **More details → Install anyway** (it's your own app).
3. Open **LIFE OS**, enter your server address (`192.168.0.105:8000` or `lifeos-xxxx.onrender.com`), tap **Connect**, then log in.

To switch servers later, go to **Settings → Connect your phone → Change server**, or tap **Change** on the login screen.

### Updates (optional stable signing)
By default the APK is signed with a temporary key, so to install a newer version you may need to uninstall the old app first. That's harmless: your data lives on the server, and you only re-enter the address and log in.

To make updates install over the top, create a signing key **once on your PC** (Java's `keytool`, installed with Android Studio or any JDK):
```bash
keytool -genkeypair -v -keystore lifeos.jks -alias lifeos -keyalg RSA -keysize 2048 -validity 10000
```
Then add these four repository secrets on GitHub (**Settings → Secrets and variables → Actions**):

| Secret | Value |
|---|---|
| `LIFEOS_KEYSTORE_BASE64` | the file encoded as base64: Windows PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes("lifeos.jks"))`, macOS/Linux `base64 -w0 lifeos.jks` |
| `LIFEOS_KEYSTORE_PASSWORD` | the keystore password you chose |
| `LIFEOS_KEY_ALIAS` | `lifeos` |
| `LIFEOS_KEY_PASSWORD` | the key password (same as the keystore password if you pressed Enter) |

Keep `lifeos.jks` safe and **never commit it**. Every APK after that is signed with your key.

### Build the APK yourself (optional)
Install Android Studio, then from the `frontend` folder:
```bash
npm install
npm run build
npx cap sync android
npx cap open android      # Android Studio → Build → Build APK(s)
```

---

## Troubleshooting
| Problem | Fix |
|---|---|
| "Could not reach the server" | Is LIFE OS running? Are the phone and PC on the same Wi-Fi (not mobile data or a guest network)? Did you allow Python in Windows Firewall? Try the exact address from the LIFE-OS window. |
| The address changed | Home routers can give the PC a new IP. Check the LIFE-OS window or Settings → Connect your phone. For a fixed address, set a DHCP reservation for your PC in the router. |
| Online server is slow on first open | The free plan is waking up. Wait about a minute. |
| No notifications | Allow notifications when asked. Reminders arrive while the app is open or running in the background; there's no push service when the app is fully closed. |
| APK won't install over the old one | Uninstall the old LIFE OS app, then install (or set up stable signing above). |
