// Byte-identity gate: pbkdf2 (native-first, pure-TS fallback) vs Node crypto.
// Vectors: RFC 7914 §11 (PBKDF2-HMAC-SHA256 — NOT RFC 6070, which is SHA1)
// plus real vault params. Node is the reference oracle.
//
// In bare Node there is no native module, so requireOptionalNativeModule
// returns null and this exercises the pure-TS fallback path. (The native path
// is verified on-device via the dev self-test; see mission plan Phase 4b.)
// __DEV__ is a React Native global; define it for bare Node (dev = true).
(globalThis as any).__DEV__ = (globalThis as any).__DEV__ ?? true;

import { pbkdf2 } from "../pbkdf2";
import * as nodeCrypto from "crypto";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

let pass = 0, fail = 0;
async function checkVsNode(name: string, pw: string, salt: Uint8Array | string, iters: number, dkLen: number) {
  const saltB = typeof salt === "string" ? new Uint8Array(Buffer.from(salt, "hex")) : salt;
  const pwB = new TextEncoder().encode(pw);
  const got = hex(await pbkdf2(pwB, saltB, iters, dkLen));
  const want = hex(nodeCrypto.pbkdf2Sync(pw, saltB, iters, dkLen, "sha256"));
  if (got === want) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name}\n  got:  ${got}\n  want: ${want}`); }
}

(async () => {
  await checkVsNode("RFC7914 passwd/salt c=1 dk=64", "passwd", "salt", 1, 64);
  await checkVsNode("RFC7914 Password/NaCl c=80000 dk=64", "Password", "NaCl", 80000, 64);
  await checkVsNode("vault params c=210000 dk=32 (emoji pw)", "hunter2!🦈", "00112233445566778899aabbccddeeff", 210000, 32);
  await checkVsNode("edge: single-char pw", "x", "ff".repeat(16), 1000, 32);
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
