// dialWorkletDefaults.test.ts — guard against the Reanimated 4 worklet
// default-parameter bug class (2026-12-14).
//
// BUG: Reanimated 4's worklets Babel plugin captures module-level constants
// referenced in a worklet BODY, but identifiers used ONLY as DEFAULT PARAMETER
// VALUES are not captured into the worklet closure. When the worklet runs on the
// UI thread and evaluates such a default, it throws ReferenceError
// ("Property 'MAX_STEPS' doesn't exist"), which aborts the native process.
//
// FIX (applied): worklet params are made optional (`x?: number`) and defaulted
// INSIDE the body via `x ?? DIAL_PHYSICS.X`. This test reads dialMath.ts and
// FAILS if any function carrying a 'worklet'; directive has a default parameter,
// so this bug class can never silently come back.

import { test } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const SRC = fileURLToPath(new URL("../components/dialMath.ts", import.meta.url));

test("no worklet function has a default parameter", () => {
  const src = readFileSync(SRC, "utf8");
  const lines = src.split("\n");

  // Walk the file, tracking the current function's signature and whether it is
  // a worklet. A "worklet function" is one whose body contains a 'worklet';
  // directive. We collect each exported function's parameter list and check.
  const offenders: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fnMatch = line.match(/^export function (\w+)\s*\((.*)/);
    if (fnMatch) {
      const name = fnMatch[1];
      // Gather the full signature until the closing `):` or `) {`.
      let sig = fnMatch[2];
      let j = i;
      while (!/\)\s*:\s*\w+\s*\{?\s*$/.test(sig) && !/\)\s*\{?\s*$/.test(sig) && j < lines.length - 1) {
        j++;
        sig += " " + lines[j].trim();
      }
      // Determine if this function is a worklet: scan its body for 'worklet';
      // (body starts after the signature line; look ahead a few lines).
      let isWorklet = false;
      for (let k = j; k < Math.min(j + 4, lines.length); k++) {
        if (/'worklet';/.test(lines[k])) {
          isWorklet = true;
          break;
        }
        // stop at the next function or end of a short body
        if (/^export function /.test(lines[k])) break;
      }
      if (isWorklet) {
        // Extract just the parameter list (between the first ( and its matching )).
        // A default param is an `=` that is NOT part of `??`/`>=`/`<=`/`==` and
        // not inside the body. We look for `identifier: type = value` or `id = value`.
        const paramPart = sig.replace(/^[^{]*\)/, ""); // strip up to closing paren
        // Detect ` = ` assignments in the signature (parameter defaults).
        // Ignore optional markers `?:` (those are fine) and `??`.
        const hasDefault = /[^?]<>=|:\s*[\w<>\[\]]+\s*=/.test(sig.replace(/\?\?/g, ""));
        // More robust: find any `=` preceded by a param (not `??`, `>=`, `<=`, `==`, `!=`).
        const eqMatches = sig.match(/(^|[^<>=!])=([^=]|$)/g) || [];
        const realDefault = eqMatches.some((m) => !m.includes("??"));
        if (realDefault) {
          offenders.push(`${name}: ${sig.trim()}`);
        }
      }
      i = j + 1;
      continue;
    }
    i++;
  }

  assert.deepStrictEqual(
    offenders,
    [],
    `Worklet function(s) have default parameter(s), which Reanimated 4 does not ` +
      `capture into the worklet closure (throws ReferenceError on the UI thread).\n` +
      `Make the param optional (x?: T) and default it in the body (x ?? DIAL_PHYSICS.X).\n` +
      `Offenders:\n${offenders.join("\n")}`,
  );
});

test("DIAL_PHYSICS is exported and holds the tuning constants", () => {
  const src = readFileSync(SRC, "utf8");
  assert.match(src, /export const DIAL_PHYSICS/, "DIAL_PHYSICS must be exported");
  for (const key of ["FRICTION", "STOP_V", "MAX_STEPS", "ROW_H"]) {
    assert.match(src, new RegExp(`${key}`), `DIAL_PHYSICS should include ${key}`);
  }
});
