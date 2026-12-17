// Server check-in pre-flight — pure classification + formatting for the
// backup/restore probe. Extracted from screens/ProfileScreen.tsx 2026-12-17
// (test-net mission, Allen's 4b decision) so the decision logic is
// unit-testable without React/native. Behavior-identical to the device-verified
// flow, with one deliberate implementation note: classification is STRUCTURAL
// (status / networkFailure / message) rather than `instanceof ApiError`, so
// this module never imports src/api — whose graph (tokenStore -> secureStore)
// uses TS parameter properties that node's strip-only mode cannot parse, and
// which would drag native storage into the test graph. In practice the only
// throwers are the api layer (ApiError: carries all three fields) and fetch
// (TypeError: no numeric status) — structurally and behaviorally equivalent.
// Pinned semantics: test/serverProbe.test.ts.

export type Probe =
  | { ok: true; line: string }
  | { ok: false; kind: "notLinked" | "network" | "other"; detail?: string };

/** Classify a probe failure into the recovery kind the UI needs. Pure. */
export function classifyProbeError(e: unknown): Probe {
  const err = e as
    | { status?: unknown; networkFailure?: unknown; message?: unknown }
    | null
    | undefined;
  if (err !== null && typeof err === "object" && typeof err.status === "number") {
    if (err.status === 401) return { ok: false, kind: "notLinked" };
    if (err.networkFailure) return { ok: false, kind: "network" };
    return {
      ok: false,
      kind: "other",
      detail: typeof err.message === "string" ? err.message : undefined,
    };
  }
  return { ok: false, kind: "other" };
}

/** Success line for the warning modal. Pure. Exact device-verified copy. */
export function formatServerLine(stats: { logs: number; prs: number }): string {
  return `The server holds ${stats.logs} logs · ${stats.prs} PRs.`;
}
