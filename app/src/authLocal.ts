// Local credential hashing for offline sign-in (Phase 3.0 S7, Model B).
//
// The device stores a SALTED PBKDF2-HMAC-SHA256 hash of each known user's
// password in the local vault (credStore). Sign-in is 100% local:
// verifyPassword() recomputes the hash and compares in constant time — NO
// plaintext is ever stored, and sign-in NEVER touches the server.
//
// Why PBKDF2 (and not scrypt): the web build has no WebCrypto.scrypt and no
// node:crypto, and a hand-rolled scrypt (Salsa20/8) is error-prone to verify.
// PBKDF2-HMAC-SHA256 is built entirely from the project's already-VERIFIED
// SHA-256/HMAC (src/sha256.ts, proven against FIPS/RFC vectors and Node's
// crypto.pbkdf2Sync). 600,000 iterations is the CURRENT OWASP Password Storage
// recommendation for PBKDF2-HMAC-SHA256 (verified 2026-12-13 against
// cheatsheetseries.owasp.org — the old 210k figure is the SHA-512 number and
// was ~3x under-guideline for SHA-256). New hashes use 600k; OLD 210k hashes
// still verify (the parser reads iterations from the string) and are upgraded
// in the background on the next successful login (credStore.upgradeIfOutdated).
// (The server keeps its own scrypt hash in the DB and re-verifies on register —
// the device hash is only the offline sign-in verifier.)
//
// Format stored: `pbkdf2$<iterations>$<keyLen>$<saltHex>$<hashHex>`
//   iterations, keyLen, 16-byte salt, 32-byte derived key.
import { pbkdf2Async } from "./pbkdf2";

/** Target work factor for NEW hashes (OWASP PBKDF2-HMAC-SHA256, verified 2026-12-13). */
export const ITERATIONS = 600000;
const KEY_LEN = 32;
const SALT_LEN = 16;
const PREFIX = "pbkdf2";

/**
 * Sanity bounds for parsed hash parameters (Claude review #4). A corrupted or
 * tampered stored string must NOT be able to set a 1-iteration hash (weak) or
 * a 10^9-iteration hash (locks up the device). Out-of-range -> reject.
 */
const MIN_ITER = 100000;
const MAX_ITER = 5000000;
const MIN_KEY_LEN = 16;
const MAX_KEY_LEN = 64;
const SALT_HEX_LEN = 32; // 16 bytes

/** True if a stored hash string has a well-formed, in-range shape. */
export function isValidStoredHash(stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 5 || parts[0] !== PREFIX) return false;
  const iter = Number(parts[1]);
  const keyLen = Number(parts[2]);
  if (!Number.isInteger(iter) || iter < MIN_ITER || iter > MAX_ITER) return false;
  if (!Number.isInteger(keyLen) || keyLen < MIN_KEY_LEN || keyLen > MAX_KEY_LEN) return false;
  if (!/^[0-9a-f]+$/i.test(parts[3]) || parts[3].length !== SALT_HEX_LEN) return false;
  if (!/^[0-9a-f]+$/i.test(parts[4]) || parts[4].length !== keyLen * 2) return false;
  return true;
}

/** Parse a stored hash into its parts (assumes isValidStoredHash passed). */
function parseStored(stored: string): { iter: number; keyLen: number; salt: Uint8Array; hashHex: string } {
  const parts = stored.split("$");
  return {
    iter: parseInt(parts[1], 10),
    keyLen: parseInt(parts[2], 10),
    salt: hexToBuf(parts[3]),
    hashHex: parts[4],
  };
}

function bufToHex(buf: Uint8Array): string {
  let s = "";
  for (let i = 0; i < buf.length; i++) s += buf[i].toString(16).padStart(2, "0");
  return s;
}
function hexToBuf(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      const c2 = s.charCodeAt(i + 1);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      i++;
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return Uint8Array.from(out);
}
function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
  return b;
}

/**
 * Compute the stored hash string for a password at the CURRENT target
 * (ITERATIONS = 600k). New registrations and post-login upgrades use this.
 *
 * ASYNC + cooperative-yielded on the pure-TS path (see src/pbkdf2.ts); on
 * native builds the whole loop is ONE native call (sub-second).
 */
export async function hashPasswordAsync(password: string): Promise<string> {
  console.time(`[unguided] pbkdf2 hash (${ITERATIONS} iters)`);
  const salt = randomBytes(SALT_LEN);
  const dk = await pbkdf2Async(utf8(password), salt, ITERATIONS, KEY_LEN);
  console.timeEnd(`[unguided] pbkdf2 hash (${ITERATIONS} iters)`);
  return `${PREFIX}$${ITERATIONS}$${KEY_LEN}$${bufToHex(salt)}$${bufToHex(dk)}`;
}

/**
 * Re-hash a password at the CURRENT target using a FRESH salt — used by the
 * background upgrade-on-login migration (credStore.upgradeIfOutdated). Output
 * format is identical to hashPasswordAsync.
 */
export async function rehashToTarget(password: string): Promise<string> {
  return hashPasswordAsync(password);
}

/** Kept as the single export name for the hash entry point. */
export { hashPasswordAsync as hashPassword };

/** Constant-time compare of a derived key vs the expected hex. */
function ctEqualHex(a: Uint8Array, b: string): boolean {
  if (a.length * 2 !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    const hi = parseInt(b.slice(i * 2, i * 2 + 1), 16);
    const lo = parseInt(b.slice(i * 2 + 1, i * 2 + 2), 16);
    diff |= a[i] ^ (hi << 4 | lo);
  }
  return diff === 0;
}

/**
 * Verify a password against a stored `pbkdf2$...` hash string.
 * Returns false on any malformed input (never throws).
 */
/**
 * Verify a password against a stored `pbkdf2$...` hash string.
 * ASYNC + cooperative-yielded (see hashPasswordAsync). Returns false on any
 * malformed input (never throws).
 */
export async function verifyPasswordAsync(
  password: string,
  stored: string,
): Promise<boolean> {
  try {
    // Strict shape validation FIRST (Claude review #4): reject malformed or
    // out-of-range params so a corrupted/tampered string can't set a 1-iter
    // (weak) or 10^9-iter (device-lockup) hash. Iterations are read from the
    // string, so OLD 210k hashes still verify while we migrate to 600k.
    if (!isValidStoredHash(stored)) return false;
    const { iter, keyLen, salt, hashHex } = parseStored(stored);
    console.time(`[unguided] pbkdf2 verify (${iter} iters)`);
    const dk = await pbkdf2Async(utf8(password), salt, iter, keyLen);
    console.timeEnd(`[unguided] pbkdf2 verify (${iter} iters)`);
    return ctEqualHex(dk, hashHex);
  } catch {
    return false;
  }
}

/** Kept as the single export name for the verify entry point. */
export { verifyPasswordAsync as verifyPassword };
