/**
 * localStore member-scoping tests.
 *
 * The device can hold several members' rows. counts() and latestLogs() must
 * return ONLY the signed-in member's data (same pattern as listLogs /
 * listPrs: read all rows, filter in JS by member_id).
 *
 * Harness: node:test + tsx, web SQLite shim via tsconfig path fakes
 * (react-native / expo-sqlite → test/fakes/*). Same style as
 * conformance.test.ts (imports with .js extensions).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import localStore from "../app/src/localStore.js";
import { bindMember } from "../app/src/pacmanProgress.js";

// Two members on one device. A has few, old rows; B has MORE rows than the
// latestLogs limit and all of B's rows are NEWER than A's — the worst case
// for an unscoped implementation.
const A = 101;
const B = 202;
const LIMIT = 5;

// Seed once, before any assertions run.
let seeded = false;
function seed(): void {
  if (seeded) return;
  seeded = true;
  // Member A: 2 logs (old), 1 PR.
  localStore.insertLog({
    member_id: A,
    completed_at: "2026-01-01T08:00:00Z",
    lift: "Squat",
    weight: "100",
    note: "a1",
  });
  localStore.insertLog({
    member_id: A,
    completed_at: "2026-01-02T08:00:00Z",
    lift: "Bench",
    weight: "80",
    note: "a2",
  });
  localStore.insertPr({
    member_id: A,
    lift: "Squat",
    weight: 150,
    time_value: null,
    achieved_at: "2026-01-01T08:00:00Z",
  });
  // Member B: 12 logs (all NEWER than A's), 3 PRs (all newer too).
  for (let i = 0; i < 12; i++) {
    localStore.insertLog({
      member_id: B,
      completed_at: `2026-06-${String(i + 1).padStart(2, "0")}T08:00:00Z`,
      lift: "Deadlift",
      weight: String(200 + i),
      note: `b${i}`,
    });
  }
  for (let i = 0; i < 3; i++) {
    localStore.insertPr({
      member_id: B,
      lift: "Deadlift",
      weight: 220 + i,
      time_value: null,
      achieved_at: `2026-06-${String(i + 1).padStart(2, "0")}T08:00:00Z`,
    });
  }
}

test("counts() counts only the signed-in member's rows", () => {
  seed();
  bindMember(A);
  const c = localStore.counts();
  assert.equal(c.logs, 2, `counts().logs should be A's 2 logs, got ${c.logs}`);
  assert.equal(c.prs, 1, `counts().prs should be A's 1 PR, got ${c.prs}`);
});

test("latestLogs() returns the signed-in member's own latest, not newer other-member logs", () => {
  seed();
  bindMember(A);
  const logs = localStore.latestLogs(LIMIT);
  assert.equal(logs.length, 2, `A has 2 logs; latestLogs(5) returned ${logs.length}`);
  for (const l of logs) {
    assert.equal(l.member_id, A, `latestLogs leaked a row from member ${l.member_id}`);
  }
  assert.deepEqual(
    logs.map((l) => l.completed_at),
    ["2026-01-02T08:00:00Z", "2026-01-01T08:00:00Z"],
    "latestLogs should be newest-first for the bound member",
  );
});

test("switching the signed-in member switches both counts() and latestLogs()", () => {
  seed();
  bindMember(A);
  const before = localStore.counts();
  bindMember(B);
  const after = localStore.counts();
  assert.notDeepEqual(before, after, "counts() did not change when the member changed");
  assert.equal(after.logs, 12);
  assert.equal(after.prs, 3);
  const logs = localStore.latestLogs(LIMIT);
  assert.equal(logs.length, LIMIT, `B has 12 logs; latestLogs(5) returned ${logs.length}`);
  for (const l of logs) {
    assert.equal(l.member_id, B, `latestLogs leaked a row from member ${l.member_id}`);
  }
  // Newest B log is 2026-06-12; newest-first, limited to 5.
  assert.deepEqual(
    logs.map((l) => l.completed_at),
    [
      "2026-06-12T08:00:00Z",
      "2026-06-11T08:00:00Z",
      "2026-06-10T08:00:00Z",
      "2026-06-09T08:00:00Z",
      "2026-06-08T08:00:00Z",
    ],
  );
  bindMember(A);
  const back = localStore.counts();
  assert.deepEqual(back, { logs: 2, prs: 1 }, "switching back to A did not restore A's counts");
});

test("with nobody signed in, counts are zero and latestLogs() is empty", () => {
  seed();
  bindMember(null);
  const c = localStore.counts();
  assert.equal(c.logs, 0, `signed-out counts().logs should be 0, got ${c.logs}`);
  assert.equal(c.prs, 0, `signed-out counts().prs should be 0, got ${c.prs}`);
  assert.deepEqual(localStore.latestLogs(LIMIT), [], "signed-out latestLogs() should be empty");
});

test("the other member's rows are still in the store afterwards", () => {
  seed();
  bindMember(A);
  localStore.counts();
  localStore.latestLogs(LIMIT);
  bindMember(null);
  localStore.counts();
  localStore.latestLogs(LIMIT);
  bindMember(B);
  localStore.counts();
  localStore.latestLogs(LIMIT);
  bindMember(null);
  // B's rows survived untouched.
  assert.equal(localStore.listLogs(B).length, 12, "B's logs were lost");
  assert.equal(localStore.listPrs(B).length, 3, "B's PRs were lost");
  // A's rows survived too.
  assert.equal(localStore.listLogs(A).length, 2, "A's logs were lost");
  assert.equal(localStore.listPrs(A).length, 1, "A's PRs were lost");
});
