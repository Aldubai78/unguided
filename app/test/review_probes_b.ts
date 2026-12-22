// Reviewer B probes (security & concurrency) — Pac-Man joystick build ac605d5.
// Attack surface: classifier boundary math, dead-zone protocol, engine buffer/
// reversal integration under the exact event contract the joystick component
// implements (one applyInput per zone ENTRY, nothing on release/dead-zone).
//
// Note: components/PacManJoystick.tsx and screens/PacManScreen.tsx are RN
// components and cannot be executed by the bare-node test runner (no RN
// renderer in devDeps). Component-level PanResponder/AppState sequencing is
// covered by static analysis in the review report, not by these probes.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickVector,
  JOYSTICK_GEOMETRY,
} from "../src/pacman/joystick.ts";
import {
  createGame,
  createGrid,
  step,
  applyInput,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";
import { COLS, ROWS, PAC_START } from "../src/pacman/maze.ts";
import type { Direction, GameState } from "../src/pacman/types.ts";
import type { Cell } from "../src/pacman/maze.ts";

const MAX_TRAVEL = 100;
const CARDINAL_ANGLE: Record<Direction, number> = {
  right: 0,
  down: 90,
  left: 180,
  up: 270,
};
const ANGLE_DIR: Record<number, Direction> = {
  0: "right",
  90: "down",
  180: "left",
  270: "up",
};

function vectorAtAngle(angleDeg: number, radius = MAX_TRAVEL) {
  const radians = (angleDeg * Math.PI) / 180;
  return { dx: Math.cos(radians) * radius, dy: Math.sin(radians) * radius };
}

// Independent reference implementation of the approved spec:
// center dead zone = 20% of max travel (inclusive); active = within +/-30 deg
// of a cardinal axis; everything else = diagonal dead zone (no direction).
function referenceReading(dx: number, dy: number, maxTravel: number) {
  const distance = Math.hypot(dx, dy);
  if (distance <= maxTravel * JOYSTICK_GEOMETRY.centerDeadZoneRatio) {
    return { zone: "center" as const, direction: null };
  }
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  let bestAngle = 0;
  let bestDist = Infinity;
  for (const c of [0, 90, 180, 270]) {
    const raw = Math.abs(angle - c);
    const d = Math.min(raw, 360 - raw);
    if (d < bestDist) {
      bestDist = d;
      bestAngle = c;
    }
  }
  if (bestDist <= JOYSTICK_GEOMETRY.cardinalActiveHalfAngleDeg + 1e-9) {
    return { zone: "active" as const, direction: ANGLE_DIR[bestAngle] };
  }
  return { zone: "dead" as const, direction: null };
}

// --- A. Classifier: full-angle sweep against the spec reference -------------

test("sweep: every 0.5 deg at full travel matches spec reference", () => {
  for (let a = 0; a < 360; a += 0.5) {
    const { dx, dy } = vectorAtAngle(a);
    const actual = classifyJoystickVector(dx, dy, MAX_TRAVEL);
    const expected = referenceReading(dx, dy, MAX_TRAVEL);
    assert.deepEqual(
      actual,
      expected,
      `angle ${a}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
});

test("sweep: active-zone angular boundaries at +/-30 deg are exact to 1e-6 deg", () => {
  for (const card of [0, 90, 180, 270]) {
    for (const sign of [1, -1]) {
      const inside = vectorAtAngle(card + sign * (30 - 1e-6));
      const outside = vectorAtAngle(card + sign * (30 + 1e-6));
      assert.equal(
        classifyJoystickVector(inside.dx, inside.dy, MAX_TRAVEL).zone,
        "active",
        `angle ${card + sign * (30 - 1e-6)} should be active`,
      );
      assert.equal(
        classifyJoystickVector(outside.dx, outside.dy, MAX_TRAVEL).zone,
        "dead",
        `angle ${card + sign * (30 + 1e-6)} should be dead`,
      );
    }
  }
});

test("diagonal dead zones: +/-15 deg around each diagonal is dead, edges active", () => {
  for (const diag of [45, 135, 225, 315]) {
    for (const off of [0, 14.999, -14.999]) {
      const { dx, dy } = vectorAtAngle(diag + off);
      assert.equal(
        classifyJoystickVector(dx, dy, MAX_TRAVEL).zone,
        "dead",
        `angle ${diag + off} should be dead`,
      );
    }
    // exactly +/-15 from the diagonal == cardinal active boundary (inclusive)
    for (const edge of [diag - 15, diag + 15]) {
      const { dx, dy } = vectorAtAngle(edge);
      assert.equal(
        classifyJoystickVector(dx, dy, MAX_TRAVEL).zone,
        "active",
        `angle ${edge} should be active (cardinal boundary)`,
      );
    }
  }
});

// --- B. Classifier: distance attacks (req 4 — distance selects direction only)

test("distance sweep at fixed angles: center iff r <= 20% maxTravel, else constant direction", () => {
  for (const angle of [10, 100, 200, 350]) {
    const full = vectorAtAngle(angle);
    const expectedDir = referenceReading(full.dx, full.dy, MAX_TRAVEL).direction;
    for (let r = 0; r <= 250; r += 0.5) {
      const rad = (angle * Math.PI) / 180;
      const dx = Math.cos(rad) * r;
      const dy = Math.sin(rad) * r;
      const reading = classifyJoystickVector(dx, dy, MAX_TRAVEL);
      if (r <= MAX_TRAVEL * 0.2) {
        assert.equal(reading.zone, "center", `r=${r} angle=${angle} should be center`);
        assert.equal(reading.direction, null);
      } else {
        assert.equal(reading.zone, "active", `r=${r} angle=${angle} should be active`);
        assert.equal(
          reading.direction,
          expectedDir,
          `r=${r} angle=${angle}: direction must not depend on distance`,
        );
      }
    }
  }
});

test("vectors far beyond maxTravel still classify by angle only", () => {
  assert.deepEqual(classifyJoystickVector(1e6, 0, MAX_TRAVEL), { zone: "active", direction: "right" });
  assert.deepEqual(classifyJoystickVector(-1e6, 0, MAX_TRAVEL), { zone: "active", direction: "left" });
  assert.deepEqual(classifyJoystickVector(0, -1e6, MAX_TRAVEL), { zone: "active", direction: "up" });
  assert.deepEqual(classifyJoystickVector(0, 1e6, MAX_TRAVEL), { zone: "active", direction: "down" });
  // huge diagonal-ish vector near a cardinal axis stays active
  assert.equal(classifyJoystickVector(1e6, 1, MAX_TRAVEL).direction, "right");
});

test("center dead-zone boundary scales exactly with maxTravel (inclusive)", () => {
  for (const mt of [0.001, 1, 24, 100, 10000]) {
    const edge = mt * JOYSTICK_GEOMETRY.centerDeadZoneRatio;
    // hypot(x, 0) === |x| exactly, and edge computed identically to the impl
    assert.equal(classifyJoystickVector(edge, 0, mt).zone, "center", `mt=${mt} at edge`);
    assert.equal(classifyJoystickVector(edge * 0.9999, 0, mt).zone, "center");
    assert.equal(classifyJoystickVector(edge * 1.0001, 0, mt).zone, "active");
  }
});

test("signed-zero and degenerate vectors do not misclassify", () => {
  assert.equal(classifyJoystickVector(-0, 100, MAX_TRAVEL).direction, "down");
  assert.equal(classifyJoystickVector(0, -100, MAX_TRAVEL).direction, "up");
  assert.equal(classifyJoystickVector(-100, -0, MAX_TRAVEL).direction, "left");
  assert.equal(classifyJoystickVector(100, -0, MAX_TRAVEL).direction, "right");
  assert.deepEqual(classifyJoystickVector(0, 0, MAX_TRAVEL), { zone: "center", direction: null });
  // subnormal maxTravel must not throw and must return a valid reading
  const tiny = classifyJoystickVector(Number.MIN_VALUE, 0, Number.MIN_VALUE);
  assert.ok(["center", "dead", "active"].includes(tiny.zone));
});

test("non-finite inputs are rejected (component guards before calling)", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => classifyJoystickVector(bad, 0, MAX_TRAVEL), RangeError);
    assert.throws(() => classifyJoystickVector(0, bad, MAX_TRAVEL), RangeError);
  }
  for (const bad of [0, -0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => classifyJoystickVector(1, 0, bad), RangeError);
  }
});

// --- C. Engine protocol integration (the joystick event contract) -----------

const DIR_VEC: Record<Direction, { col: number; row: number }> = {
  up: { col: 0, row: -1 },
  down: { col: 0, row: 1 },
  left: { col: -1, row: 0 },
  right: { col: 1, row: 0 },
};

function walkableDirs(state: GameState, grid: Cell[][]): Direction[] {
  const out: Direction[] = [];
  for (const d of ["up", "down", "left", "right"] as Direction[]) {
    const c = state.pac.col + DIR_VEC[d].col;
    const r = state.pac.row + DIR_VEC[d].row;
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue; // skip tunnel wrap
    const cell = grid[r][c];
    if (cell.type !== "wall" && cell.type !== "ghostDoor") out.push(d);
  }
  return out;
}

function playingGame() {
  const grid = createGrid();
  const state = createGame(1);
  let guard = 0;
  while (state.phase === "levelIntro" && guard++ < 100) step(state, grid);
  assert.equal(state.phase, "playing");
  return { state, grid };
}

test("req 2+3: one zone-entry event then release/dead-zone (no events) — turn is applied from buffer and Pac-Man never stops", () => {
  const { state, grid } = playingGame();
  const dirs = walkableDirs(state, grid);
  assert.ok(dirs.length > 0, "Pac-Man start must have a walkable neighbor");
  const dir = dirs[0];

  applyInput(state, dir); // the ONLY event the joystick would send
  assert.equal(state.pacDirBuffer[0], dir);

  // release + dead-zone touches => zero further applyInput calls
  let turned = false;
  for (let i = 0; i < 5 && !turned; i++) {
    step(state, grid);
    if (state.pacDir === dir) turned = true;
  }
  assert.ok(turned, `buffered ${dir} press was never applied — buffer lost`);

  // no stop on release: pacDir persists and Pac-Man advances one cell/tick
  // while the cell ahead is walkable (fixed timestep preserved, req 1/4)
  let moved = 0;
  for (let i = 0; i < 6; i++) {
    const aheadCol = state.pac.col + DIR_VEC[dir].col;
    const aheadRow = state.pac.row + DIR_VEC[dir].row;
    const aheadWalkable =
      aheadRow >= 0 && aheadRow < ROWS && aheadCol >= 0 && aheadCol < COLS &&
      grid[aheadRow][aheadCol].type !== "wall" &&
      grid[aheadRow][aheadCol].type !== "ghostDoor";
    const before = { ...state.pac };
    step(state, grid);
    assert.equal(state.pacDir, dir, "pacDir must persist after release (no stop)");
    if (aheadWalkable && state.phase === "playing") {
      assert.equal(
        Math.abs(state.pac.col - before.col) + Math.abs(state.pac.row - before.row),
        1,
        "fixed timestep: exactly one cell per step",
      );
      moved++;
    }
  }
  assert.ok(moved >= 1, "Pac-Man must keep moving after release");
});

test("control: with no input events at all, pacDir and buffer are untouched", () => {
  const { state, grid } = playingGame();
  const initialDir = state.pacDir;
  for (let i = 0; i < 5; i++) step(state, grid);
  assert.equal(state.pacDir, initialDir);
  assert.deepEqual(state.pacDirBuffer, []);
});

test("req: joystick-style reversal (opposite zone entry) reverses instantly mid-slide", () => {
  const { state, grid } = playingGame();
  state.pacDir = "left";
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;
  applyInput(state, "right"); // knob dragged into the opposite active zone
  tryMidTickTurn(state, grid, 0.5); // mid-slide frame, as the render loop does
  assert.equal(state.pacDir, "right", "instant reversal must work mid-tick");
  assert.deepEqual(state.pacDirBuffer, [], "reversal consumes the buffer entry");
});

test("engine buffer: newest-first, deduped, capped at 3 (joystick re-entry semantics)", () => {
  const { state } = playingGame();
  applyInput(state, "up");
  applyInput(state, "down");
  applyInput(state, "left");
  applyInput(state, "right");
  assert.deepEqual(state.pacDirBuffer, ["right", "left", "down"]);
  applyInput(state, "right"); // re-entering the same zone bubbles to front, no dup
  assert.deepEqual(state.pacDirBuffer, ["right", "left", "down"]);
  assert.ok(state.pacDirBuffer.length <= 3);
});

test("phase gating parity: input dropped outside 'playing' (same as keyboard path)", () => {
  for (const phase of ["levelIntro", "dying", "gameOver", "levelClear"] as const) {
    const state = createGame(1);
    state.phase = phase;
    applyInput(state, "up");
    assert.deepEqual(state.pacDirBuffer, [], `phase ${phase} must drop input`);
    assert.equal(state.pacQueuedDir, null);
  }
});

test("PAC_START sanity: probe assumptions hold (start pos matches maze export)", () => {
  assert.deepEqual(PAC_START, { col: 14, row: 21 });
  const { state } = playingGame();
  assert.deepEqual(state.pac, PAC_START);
});
