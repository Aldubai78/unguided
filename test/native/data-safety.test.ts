// Data-safety tests — the multi-member data-loss fixes (appfix_1).
//
// REAL SQLite path: run with `npx tsx --tsconfig tsconfig.native.json --test
// test/native/*.test.ts`. tsconfig.native.json maps react-native /
// expo-sqlite / expo-secure-store to the root native/*.ts fakes (real
// node:sqlite, Platform.OS=ios), so transactions, WHERE clauses and
// RAISE(ABORT) triggers all behave like the phone. The web shim (default
// tsconfig) ignores WHERE on DELETE and cannot test any of this.
//
// globals.ts (__DEV__ = false) MUST be imported before anything that imports
// app/src/api (app-config reads __DEV__ at module load).
import "./globals.js";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

import localStore, { __dbForTests } from "../../app/src/localStore.js";
import { bindMember } from "../../app/src/pacmanProgress.js";
import { AppApi } from "../../app/src/api.js";

const A = 101;
const B = 202;

afterEach(() => bindMember(null));

// ---------------------------------------------------------------- helpers

function snapshot(table: string): any[] {
  return __dbForTests.getAllSync(`SELECT * FROM ${table} ORDER BY id`);
}

function detailsOf(id: number): string {
  const rows = __dbForTests.getAllSync<
    Array<{ details: string }>
  >("SELECT details FROM workout_logs WHERE id = ?", [id]);
  return rows[0].details;
}

function resetTables(): void {
  __dbForTests.execSync("DELETE FROM workout_logs; DELETE FROM prs;");
}

function seedLog(
  id: number,
  mid: number,
  detailsText: string,
  completedAt = "2026-01-01T00:00:00Z",
): void {
  __dbForTests.runSync(
    "INSERT INTO workout_logs (id, member_id, entry_id, wod_id, completed_at, details, notes, total_score) VALUES (?,?,?,?,?,?,?,?)",
    [id, mid, null, null, completedAt, detailsText, null, 0],
  );
}

function seedPr(
  id: number,
  mid: number,
  lift = "Squat",
  achievedAt = "2026-01-01T00:00:00Z",
): void {
  __dbForTests.runSync(
    "INSERT INTO prs (id, member_id, lift, weight, time_value, achieved_at, entry_id) VALUES (?,?,?,?,?,?,?)",
    [id, mid, lift, 100, null, achievedAt, null],
  );
}

/** A /app/pull-shaped result (rows deliberately WITHOUT game_scores keys). */
function pull(logs: any[] = [], prs: any[] = []): any {
  return {
    member: null,
    logs,
    prs,
    game_scores: {},
    pulled_at: "2026-12-16T00:00:00Z",
  };
}

// ------------------------------------------------- Restore / first sign-in

test("(1) loadFromPull replaces the bound member's rows and leaves B byte-identical", () => {
  resetTables();
  seedLog(1, A, '[{"lift":"OLD A"}]');
  seedPr(1, A);
  // B's details text has deliberate odd spacing — it must survive byte-for-byte.
  const bDetails = '[ {"lift":"B1","weight":"9"} ]';
  seedLog(2, B, bDetails, "2026-02-02T00:00:00Z");
  seedPr(2, B, "Bench", "2026-02-02T00:00:00Z");
  const bLogsBefore = snapshot("workout_logs").filter((r) => r.member_id === B);
  const bPrsBefore = snapshot("prs").filter((r) => r.member_id === B);

  bindMember(A);
  localStore.loadFromPull(
    pull(
      [
        {
          member_id: A,
          completed_at: "2026-03-03T00:00:00Z",
          details: [{ lift: "NEW A" }],
          total_score: 5,
        },
      ],
      [
        {
          member_id: A,
          lift: "Deadlift",
          weight: 200,
          time_value: null,
          achieved_at: "2026-03-03T00:00:00Z",
        },
      ],
    ),
  );

  // A: old row gone, new row in.
  const aLogs = snapshot("workout_logs").filter((r) => r.member_id === A);
  assert.equal(aLogs.length, 1);
  assert.equal(aLogs[0].completed_at, "2026-03-03T00:00:00Z");
  assert.deepEqual(JSON.parse(aLogs[0].details), [{ lift: "NEW A" }]);
  const aPrs = snapshot("prs").filter((r) => r.member_id === A);
  assert.equal(aPrs.length, 1);
  assert.equal(aPrs[0].lift, "Deadlift");
  // B: every column of every row unchanged.
  assert.deepEqual(
    snapshot("workout_logs").filter((r) => r.member_id === B),
    bLogsBefore,
  );
  assert.deepEqual(
    snapshot("prs").filter((r) => r.member_id === B),
    bPrsBefore,
  );
  assert.equal(detailsOf(2), bDetails);
});

test("(2) a failing pulled row rolls the WHOLE restore back — both members intact", () => {
  resetTables();
  seedLog(1, A, '[{"lift":"A1"}]');
  seedLog(2, B, '[{"lift":"B1"}]', "2026-02-02T00:00:00Z");
  seedPr(2, B);
  const logsBefore = snapshot("workout_logs");
  const prsBefore = snapshot("prs");

  bindMember(A);
  // Second row violates member_id NOT NULL -> insert fails halfway.
  assert.throws(() =>
    localStore.loadFromPull(
      pull([
        {
          member_id: A,
          completed_at: "2026-04-01T00:00:00Z",
          details: [{ lift: "A2" }],
          total_score: 0,
        },
        { member_id: null, completed_at: "2026-04-02T00:00:00Z", details: [], total_score: 0 },
      ]),
    ),
  );
  assert.deepEqual(snapshot("workout_logs"), logsBefore);
  assert.deepEqual(snapshot("prs"), prsBefore);
});

test("(3) a pulled id clashing with B's row restores A and keeps B", () => {
  resetTables();
  seedLog(5, B, '[{"lift":"B5"}]');
  seedPr(5, B, "Overhead");

  bindMember(A);
  localStore.loadFromPull(
    pull(
      [
        {
          id: 5, // server id that collides with B's local row
          member_id: A,
          completed_at: "2026-05-01T00:00:00Z",
          details: [{ lift: "A5" }],
          total_score: 0,
        },
      ],
      [
        {
          id: 5,
          member_id: A,
          lift: "Snatch",
          weight: 90,
          time_value: null,
          achieved_at: "2026-05-01T00:00:00Z",
        },
      ],
    ),
  );

  const bLog = snapshot("workout_logs").find((r) => r.member_id === B);
  assert.ok(bLog, "B's row kept");
  assert.equal(bLog.id, 5);
  assert.equal(bLog.details, '[{"lift":"B5"}]');
  const aLog = snapshot("workout_logs").find((r) => r.member_id === A);
  assert.ok(aLog, "A's log restored");
  assert.notEqual(aLog.id, 5, "A's row got a fresh local id");
  assert.deepEqual(JSON.parse(aLog.details), [{ lift: "A5" }]);

  const bPr = snapshot("prs").find((r) => r.member_id === B);
  assert.ok(bPr, "B's PR kept");
  assert.equal(bPr.id, 5);
  assert.equal(bPr.lift, "Overhead");
  const aPr = snapshot("prs").find((r) => r.member_id === A);
  assert.ok(aPr, "A's PR restored");
  assert.notEqual(aPr.id, 5);
  assert.equal(aPr.lift, "Snatch");
});

test("(4) loadFromPull with nobody signed in throws and changes nothing", () => {
  resetTables();
  seedLog(1, A, '[{"lift":"A1"}]');
  seedLog(2, B, '[{"lift":"B1"}]', "2026-02-02T00:00:00Z");
  seedPr(2, B);
  const logsBefore = snapshot("workout_logs");
  const prsBefore = snapshot("prs");

  bindMember(null);
  assert.throws(() =>
    localStore.loadFromPull(
      pull([
        {
          member_id: A,
          completed_at: "2026-06-01T00:00:00Z",
          details: [],
          total_score: 0,
        },
      ]),
    ),
  );
  assert.deepEqual(snapshot("workout_logs"), logsBefore);
  assert.deepEqual(snapshot("prs"), prsBefore);
});

// ------------------------------------------------------------------ Backup

test("(5) toSyncPayload returns ONLY the signed-in member's logs and PRs", () => {
  resetTables();
  seedLog(1, A, '[{"lift":"A1"}]');
  seedLog(2, B, '[{"lift":"B1"}]', "2026-02-02T00:00:00Z");
  seedPr(1, A);
  seedPr(2, B, "Bench", "2026-02-02T00:00:00Z");

  bindMember(A);
  const payload = localStore.toSyncPayload();
  assert.ok(payload.logs.some((l) => l.member_id === A), "A's logs present");
  assert.ok(payload.prs.some((p) => p.member_id === A), "A's PRs present");
  assert.equal(
    payload.logs.filter((l) => l.member_id === B).length,
    0,
    "no B logs leak into the payload",
  );
  assert.equal(
    payload.prs.filter((p) => p.member_id === B).length,
    0,
    "no B PRs leak into the payload",
  );
});

test("(6) toSyncPayload with nobody signed in THROWS (never an empty set)", () => {
  resetTables();
  seedLog(1, A, '[{"lift":"A1"}]');
  bindMember(null);
  // An empty set would tell the server "this member deleted everything".
  assert.throws(() => localStore.toSyncPayload());
});

// ---------------------------------------------------- Delete and details layers

test("(7) 10x deleteLogs leaves every other row's raw details byte-for-byte intact", () => {
  resetTables();
  const dA1 = '[{"lift":"A1","weight":"10"}]';
  const dA2 = '[ {"lift":"A2"} ]'; // odd spacing — must not be rewritten
  let dB1 = '[{"lift":"B1"}]';
  for (let i = 0; i < 3; i++) dB1 = JSON.stringify(dB1); // multi-encoded legacy text
  seedLog(1, A, dA1);
  seedLog(2, A, dA2);
  seedLog(3, B, dB1, "2026-02-02T00:00:00Z");
  seedPr(10, A, "ATemp");
  seedPr(11, B, "BTemp", "2026-02-02T00:00:00Z");

  bindMember(A);
  for (let i = 0; i < 10; i++) {
    localStore.deleteLogs(A, [1]);
    localStore.deletePrs(A, [10]);
  }

  assert.equal(
    __dbForTests.getAllSync("SELECT id FROM workout_logs WHERE id = 1").length,
    0,
    "target log deleted",
  );
  assert.equal(detailsOf(2), dA2, "A's other log byte-identical");
  assert.equal(detailsOf(3), dB1, "B's log byte-identical (no extra JSON layer)");
  assert.equal(snapshot("workout_logs").length, 2);
  assert.equal(
    __dbForTests.getAllSync("SELECT id FROM prs WHERE id = 10").length,
    0,
  );
  const bPr = __dbForTests.getAllSync<
    Array<{ id: number; lift: string }>
  >("SELECT id, lift FROM prs WHERE id = 11");
  assert.equal(bPr.length, 1);
  assert.equal(bPr[0].lift, "BTemp");
});

test("(8) a Restore where details arrive as TEXT stores exactly one layer", () => {
  resetTables();
  bindMember(A);
  const inner = [{ lift: "Squat", weight: "100" }];
  const singleText = JSON.stringify(inner); // what GET /app/pull sends
  const doubleText = JSON.stringify(singleText); // legacy double-encoded text

  localStore.loadFromPull(
    pull([
      {
        member_id: A,
        completed_at: "2026-06-01T00:00:00Z",
        details: singleText,
        total_score: 0,
      },
      {
        member_id: A,
        completed_at: "2026-06-02T00:00:00Z",
        details: doubleText,
        total_score: 0,
      },
    ]),
  );

  const rows = snapshot("workout_logs").filter((r) => r.member_id === A);
  assert.equal(rows.length, 2);
  for (const r of rows) {
    const once = JSON.parse(r.details);
    assert.ok(Array.isArray(once), "stored details parse to an array");
    assert.equal(
      typeof once[0],
      "object",
      "exactly one layer: first element is an object, not a string",
    );
    assert.deepEqual(once, inner);
  }
});

test("(9) an 8x-wrapped log reads correctly; invalid JSON returns [] without error", () => {
  resetTables();
  const expect = [{ lift: "Deep", weight: "50" }];
  let wrapped: string = JSON.stringify(expect);
  for (let i = 0; i < 8; i++) wrapped = JSON.stringify(wrapped);
  seedLog(1, A, wrapped);
  seedLog(2, A, "not json {{{", "2026-01-02T00:00:00Z");

  bindMember(A);
  const fromList = localStore.listLogs(A).find((l) => l.id === 1);
  assert.ok(fromList);
  assert.deepEqual(fromList.details, expect, "8x-wrapped details unwrap fully");
  const fromLatest = localStore.latestLogs(10).find((l) => l.id === 1);
  assert.ok(fromLatest);
  assert.deepEqual(fromLatest.details, expect);
  const payload = localStore.toSyncPayload();
  const fromPayload = payload.logs.find(
    (l) => l.completed_at === "2026-01-01T00:00:00Z",
  );
  assert.ok(fromPayload);
  assert.deepEqual(fromPayload.details, expect);

  // Invalid JSON: [] without throwing, and the raw column is untouched.
  const rawBefore = detailsOf(2);
  assert.deepEqual(
    localStore.listLogs(A).find((l) => l.id === 2)!.details,
    [],
  );
  assert.equal(detailsOf(2), rawBefore);
});

test("(11) deleteLogs runs in ONE transaction that rolls back on error", () => {
  resetTables();
  seedLog(77, A, '[{"lift":"X"}]');
  seedLog(78, A, '[{"lift":"Y"}]', "2026-01-02T00:00:00Z");
  __dbForTests.execSync(
    "CREATE TRIGGER trg_abort_del BEFORE DELETE ON workout_logs " +
      "WHEN OLD.id = 77 BEGIN SELECT RAISE(ABORT, 'test-abort'); END;",
  );

  bindMember(A);
  assert.throws(() => localStore.deleteLogs(A, [77, 78]));
  // ROLLED BACK: both rows still there, byte-for-byte.
  assert.equal(snapshot("workout_logs").length, 2);
  assert.equal(detailsOf(77), '[{"lift":"X"}]');
  assert.equal(detailsOf(78), '[{"lift":"Y"}]');

  __dbForTests.execSync("DROP TRIGGER trg_abort_del;");
  // Sanity: without the trigger the same call commits.
  localStore.deleteLogs(A, [77]);
  assert.equal(snapshot("workout_logs").length, 1);
  assert.equal(detailsOf(78), '[{"lift":"Y"}]');
});

// ------------------------------------------------------------- Client header

test("(10) every api.ts request sends X-Unguided-Client: 2", async () => {
  const calls: Array<{ url: string; headers: Record<string, string> | undefined }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, opts: any) => {
    calls.push({ url: String(url), headers: opts?.headers });
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({}),
    } as any;
  }) as any;
  try {
    const api = new AppApi("http://example.test");
    await api.post("/app/test-post", {}); // request()/doFetch -> headers()
    await api.pingChamber(1000); // the tokenless chamber fetch
  } finally {
    globalThis.fetch = origFetch;
  }
  assert.ok(calls.length >= 2, `expected >= 2 fetches, saw ${calls.length}`);
  for (const c of calls) {
    assert.equal(
      c.headers?.["X-Unguided-Client"],
      "2",
      `missing X-Unguided-Client on ${c.url}`,
    );
  }
});

test("(7b) one member cannot delete another member's log or PR", () => {
  resetTables();
  seedLog(1, B, '[{"lift":"B1"}]');
  seedPr(1, B);
  bindMember(A);
  localStore.deleteLogs(A, [1]);
  localStore.deletePrs(A, [1]);
  assert.equal(snapshot("workout_logs").length, 1);
  assert.equal(snapshot("prs").length, 1);
});
