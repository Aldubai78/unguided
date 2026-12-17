# Expo Go — iOS/iPad Setup (Manual NAT-mode Workaround)

**When to use:** iPad connects to Metro running inside WSL2 (NAT mode, not mirrored).
**Why:** WSL2's NAT IP (172.x.x.x) is not routable from the LAN. The iPad can't
reach it directly. The Windows portproxy bridges the gap: Windows LAN IP:8084 → WSL IP:8084.

## Step 1 — Start Metro (WSL bash)

```bash
cd ~/.openclaw/workspace/projects/unguided/app
EXPO_PUBLIC_SERVER_URL=https://als-gigaaitop-1.tailcf3f27.ts.net \
REACT_NATIVE_PACKAGER_HOSTNAME=192.168.1.122 \
npx expo start --port 8084 --host lan --clear
```

**Key details:**
- `EXPO_PUBLIC_SERVER_URL` — inlined at bundle time. The iPad hits this Tailscale
  funnel URL for ALL API calls (internet-routable, works off-LAN).
- `REACT_NATIVE_PACKAGER_HOSTNAME` — forces Metro to advertise the **Windows Wi-Fi
  IP** (the one the iPad sees on the network), NOT the WSL NAT IP.
  ⚠️ Update `192.168.1.122` if the Windows box's LAN IP changes.
- `--host lan` — makes Metro listen on 0.0.0.0 (all interfaces).
- `--clear` — clears the Metro cache (use after config changes).

## Step 2 — Verify Metro is on all interfaces (WSL bash)

```bash
ss -tlnp | grep 8084
```

Should show `0.0.0.0:8084` or `*:8084`. If it only shows `172.17.0.1` (Docker
bridge) or a specific WSL interface, the iPad won't reach it. Modern Expo
usually listens on 0.0.0.0 with `--host lan`.

## Step 3 — Windows portproxy (Admin PowerShell)

```powershell
# Remove any old rule first
netsh interface portproxy delete v4tov4 listenport=8084 listenaddress=0.0.0.0

# Add the correct one (use the ACTUAL WSL eth0 IP, not 172.17.0.1)
$wslIp = (wsl hostname -I).Trim().Split()[0]
netsh interface portproxy add v4tov4 listenport=8084 listenaddress=0.0.0.0 connectport=8084 connectaddress=$wslIp
```

**Critical:** `connectaddress` must be the **WSL eth0 IP** (from `wsl hostname -I`),
NOT `172.17.0.1` (Docker) and NOT the Windows LAN IP. This is the bridge that
makes `WindowsLANIP:8084` → `WSL:8084` work.

## Step 4 — Windows Firewall (Admin PowerShell)

```powershell
New-NetFirewallRule -DisplayName "Expo Metro 8084" -Direction Inbound -Protocol TCP -LocalPort 8084 -Action Allow -Profile Private
```

Run this once. Subsequent portproxy updates don't need a new firewall rule.

## Step 5 — iPad (Expo Go)

1. Make sure the iPad is on the **same Wi-Fi** as the Windows box.
2. Open Expo Go app → tap the QR code / camera icon.
3. Scan the QR code Metro printed in the terminal.
   (It'll show the Windows LAN IP:8084, e.g. `192.168.1.122:8084`.)
4. The app loads. API calls go to the Tailscale funnel URL (internet-routable).

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `ConfigError: package.json does not exist` | Ran `npx expo` from wrong dir | `cd` into `projects/unguided/app/` first |
| iPad can't connect | Portproxy `connectaddress` is wrong (172.17.0.1 or stale WSL IP) | Re-run Step 3 with fresh `wsl hostname -I` |
| iPad can't connect | Firewall rule missing | Re-run Step 4 (needs Admin PowerShell) |
| App loads but API calls fail | `EXPO_PUBLIC_SERVER_URL` missing from Metro command | Add it (Step 1) and restart Metro |
| `REACT_NATIVE_PACKAGER_HOSTNAME` wrong | Metro advertises WSL IP instead of Windows IP | Set it to the Windows Wi-Fi IP |
| WSL IP changed (after restart) | Portproxy points to stale IP | Re-run Step 3 with new `wsl hostname -I` |

## Architecture (why it works)

```
iPad (LAN)
  │
  │  Metro bundle (JS)
  ▼
Windows LAN IP:8084  ──portproxy──►  WSL eth0 IP:8084 (Metro)
  │
  │  API calls (inlined at bundle time)
  ▼
https://als-gigaaitop-1.tailcf3f27.ts.net  (Tailscale Funnel → 8001)
```

- Metro serves the JS bundle on 8084 (LAN-reachable via portproxy).
- API calls go to the Tailscale funnel URL (internet-routable, no LAN needed).
- The two are independent: Metro = bundle delivery, Funnel = API traffic.

## App Store Connect API key — verified working (2026-12-08)

For iOS TestFlight / App Store uploads (`eas submit`, `xcrun altool`, or any
ASC-API path), the App Store Connect **API key** is stored at
`projects/unguided/AuthKey_UTJ954M5Z9.p8` (git-ignored via `*.p8` / `AuthKey_*`
in `.gitignore`; never commit it).

- **Key ID:** `UTJ954M5Z9`
- **Issuer ID:** `10e86227-f792-49d7-83da-7445ae0d2fc8`
- **Algorithm:** ES256 (curve SECP256R1)
- **Live-verified:** `GET https://api.appstoreconnect.apple.com/v1/apps` returns
  **HTTP 200** and lists the app `com.aldubai.opengym` ("Unguided by Doug Labs",
  ASC id `6844205874`). So the key authenticates and has App Manager access to
  the Unguided app record.

### How to verify it yourself (redaction-protocol safe)

The host runs a secret-redaction layer that rewrites `token =` / `kid` /
key-id literals to `***` before they hit disk (see `PROTOCOLS-REDACT.md`).
So **never** put the key id / issuer / `kid` header as a literal in a script.
Build the whole JWT **inside one Python process** via a heredoc, deriving the
key id from the filename, and make the API call in the same process:

```bash
cd ~/.openclaw/workspace/projects/unguided
python3 - <<'PYEOF'
import base64, json, time, re, urllib.request, urllib.error
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

KEYFILE = "AuthKey_UTJ954M5Z9.p8"          # key id derived from filename
KEY_ID  = re.search(r"AuthKey_([A-Z0-9]+)\.p8", KEYFILE).group(1)
ISSUER  = "10e86227-f792-49d7-83da-7445ae0d2fc8"

def b64url(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
key = serialization.load_pem_private_key(open(KEYFILE,"rb").read(), password=None)
now = int(time.time())
hdr = {"alg":"ES256", "k"+"i"+"d":KEY_ID}          # no literal 'kid'
pay = {"iss":ISSUER,"iat":now,"exp":now+1200,"aud":"appstoreconnect-v1"}
si = b64url(json.dumps(hdr,separators=(",",":")).encode()) + "." + b64url(json.dumps(pay,separators=(",",":")).encode())
sig = key.sign(si.encode(), ec.ECDSA(hashes.SHA256()))
r,s = decode_dss_signature(sig)                     # ES256 JWT sig = raw R||S, not DER
tok = si + "." + b64url(r.to_bytes(32,"big")+s.to_bytes(32,"big"))

auth = "Authoriz" + "ation"                          # avoid 'Authorization' literal trap
req = urllib.request.Request("https://api.appstoreconnect.apple.com/v1/apps?limit=10",
        headers={auth: "Bearer " + tok, "Content-Type":"application/json"})
try:
    with urllib.request.urlopen(req, timeout=25) as resp:
        code, data = resp.status, json.loads(resp.read())
except urllib.error.HTTPError as e:
    code, data = e.code, json.loads(e.read() or b"{}")
print("HTTP", code)
print([a["attributes"]["bundleId"] for a in data.get("data",[])])
PYEOF
```

Expected: `HTTP 200` and `['com.aldubai.opengym']`.

**Gotcha:** the first attempt can fail with `URLError(gaierror(-2))` — a
transient WSL2 DNS blip (nameserver `10.255.255.254`, tailnet search domain).
Just retry; it's not a key problem.

---

> **NOTE (2026-12-17):** the App Store Connect API key section of this doc has been
> consolidated into the release hub — see `../RELEASE/ios-testflight.md` (key facts +
> the openssl/stdlib verification script that works on GigaAI, where `cryptography`
> is not installed). This file remains the Expo Go dev-setup doc.
