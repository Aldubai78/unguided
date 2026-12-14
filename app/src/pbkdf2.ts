// PBKDF2-HMAC-SHA256 (RFC 2898) — native-first with pure-TS fallback.
//
// ROUTING (2026-12-13):
//   - Native builds (TestFlight / APK): modules/pbkdf2 runs the ENTIRE
//     210k-iteration loop in ONE bridge call (Kotlin javax.crypto.Mac loop on
//     Android, CommonCrypto CCKeyDerivationPBKDF on iOS) -> sub-second.
//     The old expo-crypto-per-iteration approach did 420k bridge calls
//     (~36 µs each) = ~15 s; iterations are a strict chain, so batching is
//     impossible — one native call for the whole loop is the only fix.
//   - Expo Go / web / native-module-missing: pure-TS fallback below
//     (src/sha256.ts), cooperative-yielded so the UI never freezes.
//
// BYTE-IDENTICAL GUARANTEE: password and salt cross the bridge as HEX (this
// file owns the bytes; the app's one true UTF-8 encoder in authLocal.ts owns
// the string->bytes step), so native never touches string encoding. Same math,
// same order, same stored-hash format `pbkdf2$210000$32$salt$dk` — existing
// vaults verify on both paths. Verified by app/src/__tests__/pbkdf2-verify.ts
// (RFC 7914 §11 vectors + vault params vs Node crypto.pbkdf2Sync).
import { hmacSha256 } from "./sha256";
import Pbkdf2Native from "../modules/pbkdf2/src/Pbkdf2Module";

// Yield strategy (2026-12-13): time-based, not count-based.
// Old: every 2000 iterations -> setTimeout(0). On RN, setTimeout(0) can wait
// for the next frame (~16ms), so ~105 yields added ~1.7s of pure waiting on
// top of the hash work. New: run ~8ms of hashing, then setImmediate (runs on
// the next event-loop tick, no frame wait). Output bytes are UNAFFECTED —
// yielding never touches U/T state.
const YIELD_SLICE_MS = 8;

async function yieldToUI(): Promise<void> {
  await new Promise<void>((r) => setImmediate(r));
}

/** Hex helpers — the ONLY thing that crosses the native bridge. */
function toHex(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}
function fromHex(h: string): Uint8Array {
  const out = new Uint8Array(h.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * pbkdf2Async(password, salt, iterations, dkLen) -> Promise<dkLen bytes>.
 * Standard PBKDF2 (RFC 2898) with HMAC-SHA256 as the PRF.
 * Routes to the native single-call module when available; pure-TS fallback
 * otherwise. Byte-identical on both paths.
 */
export async function pbkdf2Async(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  dkLen: number,
): Promise<Uint8Array> {
  if (Pbkdf2Native) {
    const hex = await Pbkdf2Native.deriveSha256(
      toHex(password),
      toHex(salt),
      iterations,
      dkLen,
    );
    return fromHex(hex);
  }
  if (!__DEV__) {
    // Should NEVER happen in a release build: the local module is linked at
    // build time. If we get here, the module name drifted from Name("Pbkdf2")
    // or the native build is stale — surface it loudly instead of silently
    // falling back to the slow path in production.
    console.error(
      "[pbkdf2] native module MISSING in release build — falling back to pure-TS (SLOW). " +
        "Check modules/pbkdf2 name matches requireOptionalNativeModule('Pbkdf2') and rebuild.",
    );
  }
  return pbkdf2Ts(password, salt, iterations, dkLen);
}

/** Pure-TS PBKDF2 fallback (Expo Go / web / native-module-missing). */
async function pbkdf2Ts(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  dkLen: number,
): Promise<Uint8Array> {
  const out = new Uint8Array(dkLen);
  const saltLen = salt.length;
  let offset = 0;
  for (let block = 1; offset < dkLen; block++) {
    const saltBlock = new Uint8Array(saltLen + 4);
    saltBlock.set(salt, 0);
    saltBlock[saltLen] = (block >>> 24) & 0xff;
    saltBlock[saltLen + 1] = (block >>> 16) & 0xff;
    saltBlock[saltLen + 2] = (block >>> 8) & 0xff;
    saltBlock[saltLen + 3] = block & 0xff;
    let U = hmacSha256(password, saltBlock);
    const T = new Uint8Array(32);
    T.set(U);
    let sliceStart = Date.now();
    for (let i = 1; i < iterations; i++) {
      U = hmacSha256(password, U);
      for (let j = 0; j < 32; j++) T[j] ^= U[j];
      if ((i & 1023) === 0 && Date.now() - sliceStart >= YIELD_SLICE_MS) {
        // Check the clock at most every 1024 iters (cheap bitmask); yield
        // only once a full ~8ms slice has elapsed.
        await yieldToUI();
        sliceStart = Date.now();
      }
    }
    const take = Math.min(32, dkLen - offset);
    out.set(T.subarray(0, take), offset);
    offset += take;
  }
  return out;
}

/** Kept as the single export for the RFC-2898 entry point. */
export { pbkdf2Async as pbkdf2 };
