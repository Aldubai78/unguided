/**
 * serverProbe.test.ts — conformance tests for the extracted pre-flight probe
 * logic (src/serverProbe.ts, extracted from ProfileScreen 2026-12-17, mission 4b).
 * Pins the decision table the device-verified modal flow depends on.
 *
 * Note: errors are constructed structurally (status/networkFailure/message)
 * because src/api's graph is node-strip-hostile (TS parameter properties in
 * tokenStore/secureStore). ApiError instances carry exactly these fields, so
 * the shapes match the production throwers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyProbeError, formatServerLine } from "../src/serverProbe.ts";

// ── classifyProbeError ─────────────────────────────────────────────────

test("401 -> notLinked (offer server login)", () => {
  const r = classifyProbeError({ status: 401, message: "bad token", networkFailure: false });
  assert.deepEqual(r, { ok: false, kind: "notLinked" });
});

test("401 wins over networkFailure (precedence pinned)", () => {
  const r = classifyProbeError({ status: 401, networkFailure: true, message: "x" });
  assert.deepEqual(r, { ok: false, kind: "notLinked" });
});

test("networkFailure (no real HTTP response) -> network", () => {
  const r = classifyProbeError({ status: 0, networkFailure: true, message: "Connection refused" });
  assert.deepEqual(r, { ok: false, kind: "network" });
});

test("other ApiError -> other with detail", () => {
  const r = classifyProbeError({ status: 500, networkFailure: false, message: "boom" });
  assert.deepEqual(r, { ok: false, kind: "other", detail: "boom" });
});

test("426 (version gate) -> other with detail", () => {
  const r = classifyProbeError({ status: 426, networkFailure: false, message: "upgrade required" });
  assert.deepEqual(r, { ok: false, kind: "other", detail: "upgrade required" });
});

test("fetch TypeError (no numeric status) -> other, no detail", () => {
  const r = classifyProbeError(new TypeError("Network request failed"));
  assert.deepEqual(r, { ok: false, kind: "other" });
});

test("null/undefined/string throws -> other, no detail", () => {
  assert.deepEqual(classifyProbeError(null), { ok: false, kind: "other" });
  assert.deepEqual(classifyProbeError(undefined), { ok: false, kind: "other" });
  assert.deepEqual(classifyProbeError("weird"), { ok: false, kind: "other" });
});

// ── formatServerLine ───────────────────────────────────────────────────

test("success line: exact device-verified copy", () => {
  assert.equal(formatServerLine({ logs: 11, prs: 10 }), "The server holds 11 logs · 10 PRs.");
});

test("success line: zeros", () => {
  assert.equal(formatServerLine({ logs: 0, prs: 0 }), "The server holds 0 logs · 0 PRs.");
});
