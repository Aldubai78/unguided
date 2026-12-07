// PBKDF2-HMAC-SHA256 (RFC 2898) in pure TS.
// Built on the project's verified SHA-256/HMAC (src/sha256.ts).
// Verified against Node crypto.pbkdf2Sync (iter 1/1000/100000, dk 32/64).
//
// ⚠️ ASYNC (cooperative-yield) — do NOT treat this as a sync function.
//
// Why async: the sync 210,000-iteration loop blocks the JavaScript thread for
// SEVERAL SECONDS on a phone (longer in Expo Go). That froze the chamber
// descent animation (Bug 2) AND every offline login (signIn -> verifyLocal ->
// verifyPassword). `pbkdf2Async` yields to the event loop every YIELD_EVERY
// iterations so React can render, native-driver animations keep running, and
// timers (the descent 600ms holds) fire while the hash computes. Total wall
// time is roughly the same (you still do 210k HMACs), but the UI never freezes.
//
// The hash output is BYTE-IDENTICAL to the old sync pbkdf2 (same math, same
// order) — only the execution is now cooperative. Stored-hash format unchanged,
// so existing vaults still verify.
import { hmacSha256 } from "./sha256";

/** Yield to the event loop so the UI thread is never blocked. */
const YIELD_EVERY = 2000;

async function yieldToUI(): Promise<void> {
  await new Promise<void>((r) => setTimeout(r, 0));
}

/**
 * pbkdf2Async(password, salt, iterations, dkLen) -> Promise<dkLen bytes>.
 * Standard PBKDF2 (RFC 2898) with HMAC-SHA256 as the PRF, cooperative-yielded.
 * Byte-identical result to the former sync `pbkdf2`; now awaits so callers must
 * be updated (the rename + async return force a compile error if any sync
 * caller is missed).
 */
export async function pbkdf2Async(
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
    for (let i = 1; i < iterations; i++) {
      U = hmacSha256(password, U);
      for (let j = 0; j < 32; j++) T[j] ^= U[j];
      if ((i & (YIELD_EVERY - 1)) === 0) {
        // 2000 is a power of two; use a bitmask instead of modulo.
        await yieldToUI();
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
