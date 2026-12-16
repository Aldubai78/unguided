// The browser store must honour member filters on DELETE (default tsconfig = web store).
import { test } from "node:test";
import assert from "node:assert/strict";
import localStore from "../app/src/localStore.js";
import { openDatabaseSync } from "../app/shims/expo-sqlite.web.js";
import { bindMember } from "../app/src/pacmanProgress.js";

const A = 101, B = 202;
const log = (m: number, d: string) =>
  localStore.insertLog({ member_id: m, completed_at: d, lift: "Squat", weight: "100", note: "" });
const pr = (m: number, lift: string) =>
  localStore.insertPr({ member_id: m, lift, weight: 1, time_value: null, achieved_at: "2026-01-01" });

test("web: deletes and Restore touch only the rows asked for", () => {
  bindMember(A);
  const first = log(A, "2026-01-01"); log(A, "2026-01-02"); const bLog = log(B, "2026-01-03");
  pr(A, "Squat"); pr(A, "Bench"); pr(B, "Row");

  localStore.deleteLogs(A, [first, bLog]); // B's id must be ignored
  assert.equal(localStore.listLogs(A).length, 1);
  assert.equal(localStore.listLogs(B).length, 1);

  const bPr = localStore.listPrs(B)[0]!.id!;
  localStore.deletePrs(A, [localStore.listPrs(A)[0]!.id!, bPr]);
  assert.equal(localStore.listPrs(A).length, 1);
  assert.equal(localStore.listPrs(B).length, 1);

  localStore.loadFromPull({ member: null, logs: [], prs: [], game_scores: {}, pulled_at: "" });
  assert.equal(localStore.listLogs(A).length, 0);
  assert.equal(localStore.listLogs(B).length, 1);
});

test("web: an unsupported DELETE filter throws instead of clearing the table", () => {
  const db: any = openDatabaseSync("x");
  assert.throws(() => db.runSync("DELETE FROM workout_logs WHERE notes = ?", ["x"]));
});
