// authVerify.ts — THE one canonical credential-verification module.
//
// Lesson applied (2026-12-13, "the crypto was never slow — the boundary was"):
// one true codepath, many callers. Before this module, `signIn` and `reauth`
// each hand-rolled their own "check password -> get/refresh token -> persist"
// sequence, and the 600k upgrade logic lived in two places. Now there is ONE
// test, and every gym-password caller goes through it:
//
//   - signIn  (offline local gate)   -> verifyForSignIn()
//   - reauth  (server re-login)      -> verifyForServer()   [WWT10 + Backup/
//     Restore already call reauth, so they inherit this for free]
//
// Chamber is NOT here — it is Storm-passphrase-gated (POST /api/gate), a
// different secret on a different server. chamberGate keeps its own path but
// mirrors this module's call shape so all four read the same way.
//
// CONSERVATIVE REFACTOR: the logic below is MOVED, not invented. Same order of
// operations, same error handling, same token persistence as the pre-refactor
// signIn/reauth. No "while I'm in here" changes.

import { credStore } from "./credStore";
import type { AppApi } from "./api";
import { isNetworkFailure } from "./api";
import type { User, SigninResult } from "./apiTypes";

/** Result of a LOCAL (offline) verification — what signIn consumes. */
export interface LocalVerifyResult {
  /** The cached credential the local vault verified against. */
  cred: NonNullable<Awaited<ReturnType<typeof credStore.verifyLocal>>>;
  /** User shape reconstructed from the cached credential. */
  user: User;
}

/**
 * THE local-gate test (offline sign-in).
 *
 * Verifies the typed password against this device's credential vault (salted
 * PBKDF2, 600k target). NEVER touches the server. Returns the verified
 * credential + a reconstructed User, or throws "Incorrect username or password"
 * when the vault has no match.
 *
 * Side effect (background, non-gating): if the stored hash is older than the
 * current target, re-hash at 600k with a fresh salt AFTER the caller has
 * committed the sign-in. Never blocks entry; failures keep the old hash and
 * retry next login.
 */
export async function verifyForSignIn(
  username: string,
  password: string,
): Promise<LocalVerifyResult> {
  const cred = await credStore.verifyLocal(username, password);
  if (!cred) {
    throw new Error("Incorrect username or password");
  }
  const user: User = {
    id: 0,
    username: cred.username,
    role: "member",
    member_id: cred.member_id,
    display_name: cred.display_name ?? cred.username,
  };
  return { cred, user };
}

/**
 * Fire the background 600k hash upgrade for a just-signed-in user. Non-gating:
 * the caller should invoke this AFTER committing the sign-in. Failures are
 * swallowed (keep old hash, retry next login).
 */
export function upgradeHashInBackground(username: string, password: string): void {
  void credStore.upgradeIfOutdated(username, password).catch(() => {
    /* best-effort background upgrade; non-fatal */
  });
}

/** Result of a SERVER verification — what reauth/register consume. */
export interface ServerVerifyResult {
  /** The fresh session from the server. */
  res: SigninResult;
}

/**
 * THE server test (re-login / server-first paths).
 *
 * Verifies the typed password against the SERVER (api.signin), which mints a
 * fresh session token. Used by reauth (WWT10 + Backup/Restore ride it) and is
 * the shared core of register.
 *
 * Throws:
 *   - "server not available"            on network failure
 *   - "Incorrect username or password"  on 401/403 or a session-less response
 */
export async function verifyForServer(
  api: AppApi,
  username: string,
  password: string,
): Promise<ServerVerifyResult> {
  let res: SigninResult;
  try {
    res = await api.signin(username, password);
  } catch (e) {
    if (isNetworkFailure(e)) {
      throw new Error("server not available");
    }
    throw new Error("Incorrect username or password");
  }
  if (!res || !res.token || !res.user) {
    throw new Error("server returned no session — try again");
  }
  return { res };
}

/**
 * Persist a freshly server-verified credential into the offline vault (in
 * place — no data change). Best-effort: callers that don't want to block on it
 * can fire-and-forget with .catch(() => {}).
 */
export function persistServerCredential(
  user: User,
  token: string,
  password: string,
): Promise<void> {
  return credStore.saveCredential(user, token, password);
}

export const authVerify = {
  verifyForSignIn,
  verifyForServer,
  upgradeHashInBackground,
  persistServerCredential,
};
export default authVerify;
