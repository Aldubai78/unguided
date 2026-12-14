// Device credential vault (offline-first sign-in, Phase 3.0 S7, Model B).
//
// The device keeps a LOCAL record of every user that has been registered on it:
//   { username, member_id, display_name, token, passHash, cached_at }
// `passHash` is a SALTED PBKDF2-HMAC-SHA256 hash of the user's password
// (authLocal.ts). NO plaintext is ever stored.
//
// Sign-in is 100% LOCAL: verifyLocal() checks the typed password against
// passHash and, on success, restores the cached token. It NEVER calls the
// server. Register is the ONLY server path (verifies creds against 8002 and
// does the first-ever pull, then stores the credential here).
//
// Model B (locked): NO local-only identities. A user must be registered against
// the server first (register), so they exist there. This vault is a cache of
// server-known credentials for offline sign-in, not a way to create a user.
//
// Backed by SecureStore (same layer as the session token) so it survives
// sign-out and app restarts. Keyed by username (case-insensitive).
import SecureStore from "./secureStore";
import {
  hashPasswordAsync,
  verifyPasswordAsync,
  rehashToTarget,
  ITERATIONS,
} from "./authLocal";

// saveChain: serialize all saveCredential() calls so the async 210k-iter hash
// never runs two at once. A plain `void saveCredential(...)` in reauth() would
// let two quick reauths hash concurrently and let the OLDER one finish last and
// overwrite the NEWER hash. Chaining them (each awaits the previous) makes
// saves strictly FIFO — the newest call always writes last. The chain is a
// module-level promise; it never rejects (saveCredential catches internally),
// so a failure can't wedge the chain.
let saveChain: Promise<unknown> = Promise.resolve();
import type { User } from "./apiTypes";

const CRED_KEY = "unguided.creds";

export interface CredRecord {
  username: string;
  member_id: number | null;
  display_name: string | null;
  /** Last server-issued session token (for offline restore). */
  token: string;
  /** Salted PBKDF2-HMAC-SHA256 hash of the user's password (offline verify). */
  passHash: string;
  /** ISO timestamp the record was last refreshed (register or online refresh). */
  cached_at: string;
}

type Vault = Record<string, CredRecord>;

async function readVault(): Promise<Vault> {
  try {
    const raw = await SecureStore.getItemAsync(CRED_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Vault) : {};
  } catch {
    return {};
  }
}

async function writeVault(v: Vault): Promise<void> {
  await SecureStore.setItemAsync(CRED_KEY, JSON.stringify(v));
}

function norm(u: string): string {
  return u.trim().toLowerCase();
}

/**
 * Store (or refresh) a credential after a successful REGISTER (server-verified).
 * The password is hashed locally and never stored in plaintext.
 */
// Enqueue on the FIFO save chain (see saveChain above) and return the queued
// promise. The 210k-iter PBKDF2 hash runs inside `run`, so saves that would
// otherwise run concurrently (two quick reauths via `void saveCredential(...)`) are
// serialized: the newest call always writes last and can't be clobbered by a
// stale earlier hash. register() still `await`s this and gets the result.
export function saveCredential(
  user: User,
  token: string,
  password: string,
): Promise<void> {
  const run = async (): Promise<void> => {
    const key = norm(user.username);
    if (!key) return;
    const v = await readVault();
    v[key] = {
      username: user.username,
      member_id: user.member_id ?? null,
      display_name: user.display_name ?? user.username,
      token,
      // ASYNC + cooperative-yielded (210k-iter PBKDF2 must not freeze the JS
      // thread — see src/pbkdf2.ts). Runs in the background, never blocks UI.
      passHash: await hashPasswordAsync(password),
      cached_at: new Date().toISOString(),
    };
    await writeVault(v);
  };
  const p = saveChain.then(run, run); // run after the previous save, even if it rejected
  saveChain = p.catch(() => {}); // a failure must not wedge later saves
  return p;
}

/** Look up a cached credential by username. */
export async function getCredential(username: string): Promise<CredRecord | null> {
  const v = await readVault();
  return v[norm(username)] ?? null;
}

/** True if this username has been registered on this device. */
export async function hasCredential(username: string): Promise<boolean> {
  return (await getCredential(username)) !== null;
}

/**
 * Background hash-upgrade migration (Phase 5, Claude review #5).
 *
 * After a SUCCESSFUL sign-in, if the stored hash is older than the current
 * target (ITERATIONS = 600k), re-hash the password at the target with a fresh
 * salt and atomically replace the stored record. The user is ALREADY signed in
 * when this runs — it never gates entry. If anything fails (hash error, vault
 * read/write error), the OLD hash is kept and the upgrade simply retries on the
 * next login. Returns true if the record was upgraded.
 *
 * NOTE: this needs the plaintext password, so it is only called from paths
 * that legitimately hold it right after verification (offline sign-in, and the
 * server reauth flow which already re-saves the credential at the target).
 */
export async function upgradeIfOutdated(
  username: string,
  password: string,
): Promise<boolean> {
  try {
    const cred = await getCredential(username);
    if (!cred) return false;
    // Already at target? Nothing to do.
    const parts = cred.passHash.split("$");
    if (parts.length === 5 && parseInt(parts[1], 10) >= ITERATIONS) return false;
    // Re-hash at the target with a fresh salt (byte-identical format).
    const newHash = await rehashToTarget(password);
    // Atomic replace: re-read the vault, update only this record, write back.
    // If the record vanished meanwhile, skip rather than clobber.
    const v = await readVault();
    const key = norm(username);
    const current = v[key];
    if (!current) return false;
    v[key] = { ...current, passHash: newHash };
    await writeVault(v);
    console.log(`[credStore] upgraded ${key} hash to ${ITERATIONS} iters`);
    return true;
  } catch (e) {
    // Keep the old hash; retry next login. Never fatal.
    console.warn("[credStore] hash upgrade failed (will retry next login)", e);
    return false;
  }
}

/**
 * LOCAL sign-in check (the ONLY thing sign-in does). Verify the typed password
 * against the stored hash. Returns the cached credential on success (so the
 * caller can restore the session), or null on unknown username / wrong password
 * / not registered on this device. Never touches the network.
 */
export async function verifyLocal(
  username: string,
  password: string,
): Promise<CredRecord | null> {
  const cred = await getCredential(username);
  if (!cred) return null;
  // ASYNC + cooperative-yielded. Offline login no longer freezes the JS thread
  // for the 210k-iter PBKDF2 (see src/pbkdf2.ts).
  const ok = await verifyPasswordAsync(password, cred.passHash);
  return ok ? cred : null;
}

export const credStore = {
  saveCredential,
  getCredential,
  hasCredential,
  verifyLocal,
  upgradeIfOutdated,
};
export default credStore;
