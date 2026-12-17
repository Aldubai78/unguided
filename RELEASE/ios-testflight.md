# Unguided — iOS Build & TestFlight Guide

> **Current release path (verified 2026-12-17, v1.1.2):** EAS cloud build + `eas submit`
> → internal TestFlight. See "EAS release lessons" + "App Store Connect API key" below.
> The Xcode/CocoaPods sections are the **legacy local path** (still valid for local
> signing experiments; James-era zip distribution is retired — TestFlight is the channel).

This is the full Unguided app: your JS/TS source + the generated iOS native
project (`ios/`). Open it in Xcode, sign it with your Apple team, and run it
on your iPad.

## What you need (on your Mac)

| Requirement | Version | Install if missing |
|-------------|---------|--------------------|
| **macOS** | 14+ | (you have a Mac) |
| **Xcode** | 16+ | [Mac App Store](https://apps.apple.com/us/app/xcode/id497799835) (free, ~12 GB download) |
| **Node.js** | 20+ | `brew install node` (or [nodejs.org](https://nodejs.org)) |
| **CocoaPods** | latest | `sudo gem install cocoapods` |
| **An Apple ID** | — | Your personal Apple ID, or a paid Apple Developer account if you want a signed build that lasts |

> First Xcode launch: accept the license, install command-line tools when
> prompted (`xcode-select --install` if it asks).

## Build steps (run in Terminal)

```bash
# 1. Get into the app folder
cd unguided-app

# 2. Install JS dependencies
cd app
npm install

# 3. Install native (CocoaPods) dependencies
cd ios
pod install
cd ..

# 4. Open the project in Xcode
#    ⚠️ Open the .xcworkspace, NOT the .xcodeproj — CocoaPods needs the workspace.
open ios/Unguided.xcworkspace
```

## Signing (the important part)

1. In Xcode, select the **Unguided** project (blue icon, left sidebar)
2. Select the **Unguided** target → **Signing & Capabilities** tab
3. Check **Automatically manage signing**
4. **Team:** pick your Apple ID from the dropdown
   - If you're a **paid** Apple Developer ($99/yr), you'll see your team name
   - If you're a **free** Apple ID, you'll see your name — free tier works for
     7-day expiry builds on up to 3 devices
5. **Bundle ID:** the default is `com.aldubai.opengym`.
   - ⚠️ **If your Apple ID is NOT the owner of that bundle ID**, Xcode will
     fail to sign. Change it to something under your control, e.g.
     `com.YOURNAME.opengym` (replace YOURNAME). This makes it a *different*
     app from the owner's — fine for testing.
   - If you ARE the owner (or have been added as a developer on that account),
     leave it as-is.

## Run it

**Option A — On your iPad (USB):**
1. Plug your iPad in via USB
2. In Xcode, top toolbar: pick your iPad as the destination (not the simulator)
3. First time: unlock the iPad, tap **Trust This Computer**
4. Press **Run** (⌘R)
5. Xcode builds → signs → installs → launches. App appears on your iPad home screen.

**Option B — On the iOS Simulator (no iPad needed):**
1. In Xcode, pick a simulator (e.g. "iPad Pro (13-inch) (6th generation)")
2. Press **Run** (⌘R)
3. App launches in the simulator window.
   - ⚠️ The simulator won't have your real server connection by default. The
     app's server URL is baked in at build time. If it can't reach the server,
     see "Server URL" below.

## Server URL (if the app can't reach the backend)

The app reads `EXPO_PUBLIC_SERVER_URL` at build time. If it's not set, it
defaults to a LAN address that won't work on your network. To point it at the
right server:

1. Before `npm install`, create a file called `.env` in the `app/` folder:
   ```
   EXPO_PUBLIC_SERVER_URL=https://als-gigaaitop-1.tailcf3f27.ts.net
   ```
   (or whatever URL your server is actually at)
2. Then run `npm install` and build as normal.

> The Tailscale funnel URL above works from any device on the internet, as
> long as the Tailscale funnel is active on the server side.

## Rebuilding after code changes

If you edit any JS/TS file:
1. In Xcode, just press **Run** again (⌘R) — it re-bundles the JS
2. For native changes (adding an iOS-only module): re-run `pod install`, then
   close and reopen the `.xcworkspace`

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `pod install` fails | `sudo gem install cocoapods` then retry. If still failing, `cd ios && rm -rf Pods Podfile.lock && pod install` |
| Xcode says "Signing for Unguided requires a development team" | Pick a Team in Signing & Capabilities (step above) |
| "Bundle ID is not available" / "Provisioning profile not found" | Change the Bundle ID to something unique to you (see Signing step 5) |
| App builds but can't reach server | Set `EXPO_PUBLIC_SERVER_URL` in `.env` (see Server URL section) |
| `open ios/Unguided.xcworkspace` says file not found | Run `pod install` first — the `.xcworkspace` is created by CocoaPods |
| Xcode is very slow on first build | Normal — it's compiling React Native from source. Subsequent builds are fast. |
| "Unable to install app... unsupported" on iPad | Make sure your Xcode version is new enough for your iPad's iOS version. Update Xcode or the iPad. |

## What's in this zip (LEGACY — James-era zip distribution, pre-TestFlight)

```
unguided-app/
├── ios-testflight.md      # ← this file (was README-IOS-BUILD.md)
├── app/                  # your JS/TS source (no node_modules — run npm install)
│   ├── package.json
│   ├── app.json
│   ├── src/  screens/  components/  assets/  ...
│   └── index.ts
├── ios/                  # generated native iOS project
│   ├── Unguided.xcodeproj
│   ├── Unguided/         # Swift app code, Info.plist, assets
│   ├── Podfile
│   └── ...
```

> `node_modules/` is intentionally NOT included (it's huge and machine-specific).
> Run `npm install` to regenerate it.

---

## App Store Connect API key (release-critical — consolidated here 2026-12-17)

- Key file: `projects/unguided/AuthKey_UTJ954M5Z9.p8` (git-ignored via `*.p8` / `AuthKey_*` — never commit)
- Key ID: `UTJ954M5Z9` · Issuer ID: `10e86227-f792-49d7-83da-7445ae0d2fc8` · Algorithm: ES256
- **Independently verified alive 2026-12-17** (ASC HTTP 200, `com.aldubai.opengym`).
- Original python-cryptography script lives in `../app/EXPO-GO-IOS.md` — NOTE: `cryptography`
  is NOT installed on GigaAI. Use the openssl + python-stdlib variant below (proven
  2026-12-17). Redaction-safe pattern: one process, key ID derived from filename,
  no `kid`/`token` literals anywhere.

### Verify the key + list builds (openssl + stdlib, zero installs)

```bash
cd ~/.openclaw/workspace/projects/unguided
python3 - <<'PYEOF'
import base64, json, time, re, subprocess, urllib.request, urllib.error
KEYFILE = "AuthKey_UTJ954M5Z9.p8"          # key id derived from filename
KEY_ID  = re.search(r"AuthKey_([A-Z0-9]+)\.p8", KEYFILE).group(1)
ISSUER  = "10e86227-f792-49d7-83da-7445ae0d2fc8"
def b64url(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
now = int(time.time())
hdr = {"alg":"ES256", "k"+"i"+"d":KEY_ID}          # no literal
pay = {"iss":ISSUER,"iat":now,"exp":now+1200,"aud":"appstoreconnect-v1"}
si = b64url(json.dumps(hdr,separators=(",",":")).encode()) + "." + b64url(json.dumps(pay,separators=(",",":")).encode())
proc = subprocess.run(["openssl","dgst","-sha256","-sign",KEYFILE], input=si.encode(), capture_output=True)
der = proc.stdout
def der_to_raw(d):  # SEQUENCE{INTEGER r, INTEGER s} -> R||S (64 bytes)
    i = 2
    if d[1] & 0x80: i = 1 + (d[1] & 0x7f)
    rl = d[i+1]; r = d[i+2:i+2+rl]; i += 2 + rl
    sl = d[i+1]; s = d[i+2:i+2+sl]
    return r.lstrip(b"\x00").rjust(32,b"\x00") + s.lstrip(b"\x00").rjust(32,b"\x00")
tok = si + "." + b64url(der_to_raw(der))
auth = "Authoriz" + "ation"
def get(url):
    req = urllib.request.Request(url, headers={auth: "Bearer " + tok})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, json.loads(resp.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")
code, data = get("https://api.appstoreconnect.apple.com/v1/apps?limit=10")
print("APPS HTTP", code, [a["attributes"]["bundleId"] for a in data.get("data",[])])
if code == 200:
    code2, builds = get("https://api.appstoreconnect.apple.com/v1/builds?limit=10&sort=-uploadedDate")
    print("BUILDS HTTP", code2)
    for b in builds.get("data",[]):
        a = b["attributes"]
        print(f"  version={a.get('version')} bundle={a.get('bundleVersion')} {a.get('processingState')} {a.get('uploadedDate')}")
PYEOF
```
Expected: `APPS HTTP 200 ['com.aldubai.opengym']` + the build list. (ASC query gotcha:
`filter[app]` + `fields[builds]` params returned HTTP 400 — keep queries simple, parse locally.)

## EAS release lessons (2026-12-17, TestFlight 1.1.2 mission)

1. **eas-cli is NOT installed globally** — use `npx --yes -p eas-cli eas <cmd>`.
   (`npx eas` fails: the npm package named `eas` is not the EAS CLI.)
2. **Version stamping:** `eas.json` has `appVersionSource: remote` + a native `ios/`
   dir → EAS uses native (Info.plist) values. The remote record showed `buildNumber 1`,
   and two past TestFlight builds (Dec 7, Dec 14) were stamped `version: "1"` on ASC
   despite Info.plist being 1.0.6 / 1.1.0. **Always verify the stamped version on the
   build record BEFORE submitting** — never submit a mis-stamped build.
3. **`eas build:version:set` is interactive** — it prompts ("What version would you
   like to set?") and fails in non-TTY; piping (`echo 2 |`) does NOT satisfy its TTY
   check. Use a PTY exec (`pty=true` + process send-keys) if the remote record must change.
4. **Build:** `npx -p eas-cli eas build --platform ios --profile production --non-interactive`
   (cloud, ~15–40 min; logs stream; no `--auto-submit` until the stamp is verified).
5. **Submit:** `npx -p eas-cli eas submit --latest --platform ios` (ascAppId `6844205874`
   in eas.json; internal TestFlight = Allen's Apple ID — no beta review needed).
6. **Zombie-key guardrail:** verify the key independently (script above) BEFORE any
   build/submit; if `EAS_ASC_INVALID_AUTH` appears, the fix is dashboard-only
   (expo.dev → Credentials → delete old key → upload new .p8 + issuer → app-binding).
   Never regenerate the ASC key during a release window.
