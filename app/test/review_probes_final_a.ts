// Independent adversarial review probes — Pac-Man discrete detent joystick (final).
// Reviewer: independent subagent. Requirements under test (from review brief):
//  - one centered four-way detent joystick: exactly center/left/up/down/right,
//    no diagonal or analog input; distance never controls speed
//  - dead space retains current detent; release/termination recenters only the
//    knob (no direction event => Pac-Man keeps moving)
//  - one haptic + one direction event per detent change; knob at fixed detent
//  - pause/game-over/backgrounding/unmount safely recenter
//  - web keyboard input intact
//  - engine honors the LATEST detent: no older buffered direction may override
//    it during the same movement step; buffered-turn + instant-reversal preserved
//  - hit-testing handles boundaries and very small positive finite sizes
//    without dead space leaking into a cardinal
//
// Tests named "FINDING" assert the REQUIRED behavior and are expected to FAIL
// against the current code — they are the repro for the reported findings.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyJoystickTouch,
  getJoystickDetentGeometry,
  getJoystickKnobOffset,
  transitionJoystickDetent,
  type JoystickDetent,
} from "../src/pacman/joystick.ts";
import {
  applyInput,
  createGame,
  step,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";
import { COLS, ROWS, type Cell } from "../src/pacman/maze.ts";
import type { Direction, GameState } from "../src/pacman/types.ts";

const DIRECTIONS: readonly Direction[] = ["right", "down", "left", "up"];

function targetPoint(direction: Direction, size: number) {
  const g = getJoystickDetentGeometry(size);
  const c = size / 2;
  switch (direction) {
    case "right": return { x: c + g.directionTargetOffset, y: c };
    case "down": return { x: c, y: c + g.directionTargetOffset };
    case "left": return { x: c - g.directionTargetOffset, y: c };
    case "up": return { x: c, y: c - g.directionTargetOffset };
  }
}

function blankGrid(): Cell[][] {
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) => ({ type: "path" as const, col, row })),
  );
}

function playingState(col = 10, row = 10, pacDir: Direction = "right"): GameState {
  const state = createGame(1);
  state.phase = "playing";
  state.ghosts = [];
  state.pelletsLeft = 999; // avoid levelClear
  state.pac = { col, row };
  state.pacPrev = { col, row };
  state.pacDir = pacDir;
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;
  state.pacMidTickTurn = false;
  return state;
}

// ── Hit-testing: boundaries, dead space, extreme sizes ─────────────────────

test("hit-test: exact target centers hit; boundary inclusive; just-outside is dead", () => {
  for (const size of [120, 200, 240, 1000]) {
    const g = getJoystickDetentGeometry(size);
    const r = g.directionTargetRadius;
    for (const dir of DIRECTIONS) {
      const p = targetPoint(dir, size);
      assert.equal(classifyJoystickTouch(p.x, p.y, size), dir, `${dir} center @${size}`);
      // inclusive boundary on the outward axis
      const outward =
        dir === "right" ? { x: p.x + r, y: p.y }
        : dir === "left" ? { x: p.x - r, y: p.y }
        : dir === "down" ? { x: p.x, y: p.y + r }
        : { x: p.x, y: p.y - r };
      assert.equal(classifyJoystickTouch(outward.x, outward.y, size), dir, `${dir} boundary @${size}`);
      // just outside the radius (well beyond the EPSILON tolerance) must be dead
      const eps = size * 1e-6;
      const outside =
        dir === "right" ? { x: p.x + r + eps, y: p.y }
        : dir === "left" ? { x: p.x - r - eps, y: p.y }
        : dir === "down" ? { x: p.x, y: p.y + r + eps }
        : { x: p.x, y: p.y - r - eps };
      assert.equal(classifyJoystickTouch(outside.x, outside.y, size), null, `${dir} outside @${size}`);
    }
  }
});

test("hit-test: center, diagonal gaps and outside-joystick points are dead space", () => {
  const size = 200;
  const g = getJoystickDetentGeometry(size);
  const c = size / 2;
  const o = g.directionTargetOffset;
  assert.equal(classifyJoystickTouch(c, c, size), null, "exact center");
  assert.equal(classifyJoystickTouch(c + o / 2, c + o / 2, size), null, "diagonal gap right-down");
  assert.equal(classifyJoystickTouch(c - o / 2, c - o / 2, size), null, "diagonal gap left-up");
  assert.equal(classifyJoystickTouch(size * 0.02, c, size), null, "left edge dead zone");
  assert.equal(classifyJoystickTouch(-10, c, size), null, "outside left");
  assert.equal(classifyJoystickTouch(size + 10, c, size), null, "outside right");
  assert.equal(classifyJoystickTouch(c, -10, size), null, "outside top");
});

test("hit-test: very small and very large positive finite sizes never leak dead space into a cardinal", () => {
  for (const size of [1e-12, 1e-300, 1e308]) {
    // no throw anywhere
    for (const [x, y] of [[0, 0], [size / 2, size / 2], [size, size], [-1, -1]]) {
      classifyJoystickTouch(x, y, size);
    }
    // geometric center is always dead space, never a cardinal
    assert.equal(classifyJoystickTouch(size / 2, size / 2, size), null, `center @${size}`);
    // where the geometry is representable, exact target centers still hit the right cardinal
    const g = getJoystickDetentGeometry(size);
    if (g.directionTargetOffset > 0 && g.directionTargetRadius > 0 && size / 2 > 0) {
      for (const dir of DIRECTIONS) {
        const p = targetPoint(dir, size);
        assert.equal(classifyJoystickTouch(p.x, p.y, size), dir, `${dir} @${size}`);
      }
    }
  }
  // degenerate denormal size: every sample must be dead (guard returns null), never a cardinal
  for (const [x, y] of [[0, 0], [Number.MIN_VALUE / 2, Number.MIN_VALUE / 2], [Number.MIN_VALUE, Number.MIN_VALUE]]) {
    assert.equal(classifyJoystickTouch(x, y, Number.MIN_VALUE), null);
  }
});

test("hit-test: non-finite coordinates and non-positive/non-finite sizes throw", () => {
  assert.throws(() => classifyJoystickTouch(NaN, 0, 200), RangeError);
  assert.throws(() => classifyJoystickTouch(0, Infinity, 200), RangeError);
  assert.throws(() => classifyJoystickTouch(0, 0, 0), RangeError);
  assert.throws(() => classifyJoystickTouch(0, 0, -5), RangeError);
  assert.throws(() => classifyJoystickTouch(0, 0, NaN), RangeError);
  assert.throws(() => classifyJoystickTouch(0, 0, Infinity), RangeError);
});

// ── Detent model: discrete positions only, retention, single events ─────────

test("detent: dead space retains detent; each change emits exactly one event; no diagonals possible", () => {
  let detent: JoystickDetent = "center";
  const events: Direction[] = [];
  const touch = (d: Direction | null) => {
    const t = transitionJoystickDetent(detent, d);
    detent = t.detent;
    if (t.directionEvent !== null) events.push(t.directionEvent);
  };
  touch("left");   // select left
  touch(null);     // dead space retains left, no event
  touch("left");   // same target again: no duplicate event
  touch("up");     // new detent: one event
  touch(null);     // dead space retains up
  assert.equal(detent, "up");
  assert.deepEqual(events, ["left", "up"]);
  // invalid inputs rejected (no diagonal/analog values exist)
  assert.throws(() => transitionJoystickDetent("diagonal" as never, "up"), RangeError);
  assert.throws(() => transitionJoystickDetent("center", "diagonal" as never), RangeError);
});

test("detent: knob offset is fixed per detent, independent of touch distance", () => {
  const size = 200;
  const g = getJoystickDetentGeometry(size);
  for (const dir of DIRECTIONS) {
    const off = getJoystickKnobOffset(dir, size);
    const axis = dir === "left" || dir === "right" ? "x" : "y";
    const other = axis === "x" ? "y" : "x";
    assert.equal(off[other], 0);
    assert.equal(Math.abs(off[axis]), g.knobTravel);
  }
  assert.deepEqual(getJoystickKnobOffset("center", size), { x: 0, y: 0 });
  // tiny size must not throw
  getJoystickKnobOffset("up", 1e-300);
});

// ── Component wiring (source-level, RN runtime not available here) ──────────

test("component: release/termination/background/disable recenter without emitting direction", () => {
  const src = readFileSync(new URL("../components/PacManJoystick.tsx", import.meta.url), "utf8");
  assert.match(src, /onPanResponderRelease:\s*resetGesture/);
  assert.match(src, /onPanResponderTerminate:\s*resetGesture/);
  assert.match(src, /AppState\.addEventListener\("change"/);
  assert.match(src, /if \(!enabled\) resetGesture\(\)/);
  // resetGesture must NOT emit a direction event (Pac-Man keeps moving)
  const m = src.match(/resetGesture = useCallback\(\(\) => \{([\s\S]*?)\}, \[knob\]\)/);
  assert.ok(m, "resetGesture found");
  assert.doesNotMatch(m[1], /onDirection/);
  // exactly one onDirection emission site (updateFromTouch) and one haptic site
  assert.equal(src.match(/onDirectionRef\.current\(/g)!.length, 1);
  assert.equal(src.match(/Haptics\.impactAsync/g)!.length, 1);
  // knob moves to the FIXED detent offset, never analog distance
  assert.match(src, /knob\.setValue\(\s*getJoystickKnobOffset\(/);
});

test("screen: web keyboard intact; joystick native-only and gated on pause/game-over", () => {
  const src = readFileSync(new URL("../screens/PacManScreen.tsx", import.meta.url), "utf8");
  assert.match(src, /window\.addEventListener\("keydown", handleKey\)/);
  assert.match(src, /ArrowUp: "up"/);
  assert.match(src, /ArrowLeft: "left"/);
  assert.match(src, /applyInput\(stateRef\.current, dir\)/); // keyboard path unchanged
  assert.match(src, /showJoystick = Platform\.OS !== "web"/); // no joystick on web
  assert.match(src, /enabled=\{!paused && s\.phase !== "gameOver"\}/);
  assert.match(src, /const onDir = useCallback\(\(dir: Direction\) => \{[\s\S]*?applyInput\(stateRef\.current, dir\)/);
});

// ── Engine: latest detent honored, buffered-turn & reversal preserved ───────

test("engine: mid-tick latest detent is honored and older buffered entry is suppressed in the same step", () => {
  const grid = blankGrid();
  const state = playingState(10, 10, "right");
  applyInput(state, "down"); // older press
  applyInput(state, "up");   // latest detent: buffer ["up","down"]
  assert.deepEqual(state.pacDirBuffer, ["up", "down"]);
  tryMidTickTurn(state, grid, 0); // lands: applies newest "up"
  assert.equal(state.pacDir, "up");
  assert.equal(state.pacMidTickTurn, true);
  step(state, grid); // same movement step must NOT apply older buffered "down"
  assert.equal(state.pacDir, "up", "older buffered 'down' overrode latest detent 'up'");
  assert.deepEqual(state.pac, { col: 10, row: 9 }, "Pac must move up, not down");
});

test("engine: buffered turn around a corner still works (newest press survives until legal)", () => {
  const grid = blankGrid();
  grid[10][11].type = "wall"; // right is blocked
  const state = playingState(10, 10, "right");
  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0.5); // mid-slide: no early turn
  assert.equal(state.pacDir, "right");
  step(state, grid); // at tick: buffered "up" is legal -> turn
  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pac, { col: 10, row: 9 });
});

test("engine: instant reversal on a fresh opposite press still works mid-slide", () => {
  const grid = blankGrid();
  const state = playingState(10, 10, "right");
  applyInput(state, "left");
  tryMidTickTurn(state, grid, 0.5); // mid-slide reversal allowed
  assert.equal(state.pacDir, "left");
  step(state, grid);
  assert.deepEqual(state.pac, { col: 9, row: 10 });
});

test("engine: input is ignored outside the playing phase (pause safety)", () => {
  const state = playingState();
  state.phase = "paused";
  applyInput(state, "up");
  assert.deepEqual(state.pacDirBuffer, []);
  assert.equal(state.pacQueuedDir, null);
});

// ── FINDING probes (assert REQUIRED behavior; expected to FAIL now) ─────────

test("FINDING A: older buffered direction must not override the latest detent during the same movement step", () => {
  const grid = blankGrid();
  grid[9][10].type = "wall"; // latest detent "up" is blocked here; "down" is open
  const state = playingState(10, 10, "right");
  applyInput(state, "down"); // older press (was blocked earlier, still buffered)
  applyInput(state, "up");   // latest detent: buffer ["up","down"]
  tryMidTickTurn(state, grid, 0); // "up" blocked -> nothing applied, buffer kept
  assert.deepEqual(state.pacDirBuffer, ["up", "down"]);
  step(state, grid);
  // REQUIRED: the older buffered "down" must not override the latest detent "up"
  // in this same movement step; Pac should keep moving right (up stays buffered).
  assert.equal(state.pacDir, "right", "older buffered 'down' overrode latest detent 'up' in the same step");
  assert.deepEqual(state.pac, { col: 11, row: 10 });
});

test("FINDING B: a stale buffered press must not instant-reverse the latest detent", () => {
  const grid = blankGrid();
  const state = playingState(10, 10, "right");
  applyInput(state, "down"); // older press
  applyInput(state, "up");   // latest detent
  tryMidTickTurn(state, grid, 0); // latest detent "up" applied mid-tick; stale "down" remains buffered
  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pacDirBuffer, ["down"]);
  tryMidTickTurn(state, grid, 0.5); // next frame: stale "down" is opposite of "up"
  // REQUIRED: no reversal driven by a stale buffered press; latest detent "up" must hold.
  assert.equal(state.pacDir, "up", "stale buffered 'down' instant-reversed the latest detent 'up'");
});
