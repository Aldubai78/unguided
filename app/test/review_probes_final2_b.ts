// Independent adversarial concurrency/lifecycle review probes (final2, reviewer B).
// Requirements under test (no reliance on prior reviews):
//  - native four-way detent joystick: exactly center/left/up/down/right,
//    no diagonal/analog input;
//  - release/dead touches recenter without emitting direction/haptics;
//  - one direction event per actual detent entry (edge-triggered);
//  - latest detent has priority over older buffered input;
//  - input is a no-op unless phase === "playing" (paused/game-over/queued
//    callbacks after disable must not update state).
import { test } from "node:test";
import assert from "node:assert/strict";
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
  createGrid,
  step,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";
import type { Direction } from "../src/pacman/types.ts";
import type { Cell } from "../src/pacman/maze.ts";

const CARDINALS: readonly Direction[] = ["up", "down", "left", "right"];
const DETENTS: readonly JoystickDetent[] = ["center", ...CARDINALS];

function playingState() {
  const state = createGame(1);
  state.phase = "playing";
  state.ghosts = [];
  state.pelletsLeft = 999;
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;
  state.pacMidTickTurn = false;
  return state;
}

function openGrid(): Cell[][] {
  return createGrid().map((row) =>
    row.map((cell) => ({ ...cell, type: "dot" as const })),
  );
}

test("release/dead touches never emit: exhaustive over every detent", () => {
  for (const current of DETENTS) {
    const t = transitionJoystickDetent(current, null);
    assert.equal(t.detent, current, `detent must persist through dead space from ${current}`);
    assert.equal(t.directionEvent, null, `release from ${current} must not emit`);
  }
});

test("one event per actual detent entry across dead space (edge-triggered sequence)", () => {
  const events: Direction[] = [];
  let detent: JoystickDetent = "center";
  const touch = (d: Direction | null) => {
    const t = transitionJoystickDetent(detent, d);
    detent = t.detent;
    if (t.directionEvent !== null) events.push(t.directionEvent);
  };
  touch("right"); // center -> right: entry, emit
  touch(null); // dead space: detent persists, no emit
  touch("right"); // still same detent: no re-entry, no emit
  touch("up"); // right -> up: emit
  touch(null);
  touch("down"); // up -> down: emit
  touch("left"); // down -> left: emit
  touch("right"); // left -> right: emit
  assert.deepEqual(events, ["right", "up", "down", "left", "right"]);
  assert.equal(detent, "right");
  // Re-touching the current detent never re-emits, for every cardinal.
  for (const d of CARDINALS) {
    const t = transitionJoystickDetent(d, d);
    assert.equal(t.directionEvent, null);
    assert.equal(t.detent, d);
  }
});

test("touch classification is rotationally symmetric; center and diagonals are always dead", () => {
  // 90° clockwise on screen (y down): (dx,dy) -> (-dy,dx); right->down->left->up->right.
  const NEXT: Record<Direction, Direction> = {
    right: "down",
    down: "left",
    left: "up",
    up: "right",
  };
  for (const size of [7, 50, 200]) {
    const c = size / 2;
    const stepPx = size <= 50 ? 1 : 4;
    for (let y = 0; y < size; y += stepPx) {
      for (let x = 0; x < size; x += stepPx) {
        const d = classifyJoystickTouch(x, y, size);
        const dx = x - c;
        const dy = y - c;
        const rx = c - dy;
        const ry = c + dx;
        const rd = classifyJoystickTouch(rx, ry, size);
        if (d === null) {
          assert.equal(rd, null, `null at (${x},${y}) size ${size} must rotate to null`);
        } else {
          assert.ok(CARDINALS.includes(d), `only cardinals may classify, got ${d}`);
          assert.equal(rd, NEXT[d], `rotational symmetry broken at (${x},${y}) size ${size}`);
        }
      }
    }
    assert.equal(classifyJoystickTouch(c, c, size), null, "exact center is dead");
    // Four diagonal rays at several radii: never a direction (no diagonal input).
    for (const r of [size * 0.05, size * 0.2, size * 0.34, size * 0.45]) {
      const k = r / Math.SQRT2;
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        assert.equal(
          classifyJoystickTouch(c + sx * k, c + sy * k, size),
          null,
          `diagonal ray must be dead at r=${r} size=${size}`,
        );
      }
    }
  }
});

test("within a target the hit is distance-independent (discrete detent, no analog)", () => {
  const size = 200;
  const g = getJoystickDetentGeometry(size);
  const c = size / 2;
  const rightX = c + g.directionTargetOffset;
  const r = g.directionTargetRadius;
  assert.equal(classifyJoystickTouch(rightX, c, size), "right");
  assert.equal(classifyJoystickTouch(rightX + r * 0.99, c, size), "right");
  assert.equal(classifyJoystickTouch(rightX, c + r * 0.99, size), "right");
  assert.equal(classifyJoystickTouch(rightX + r + 1, c, size), null);
  // Knob offset depends only on the detent, never on touch distance.
  for (const d of CARDINALS) {
    const off = getJoystickKnobOffset(d, size);
    const travel = g.knobTravel;
    const [ex, ey] =
      d === "right" ? [travel, 0] : d === "left" ? [-travel, 0]
      : d === "down" ? [0, travel] : [0, -travel];
    assert.deepEqual(off, { x: ex, y: ey });
    assert.equal(Math.hypot(off.x, off.y), travel);
  }
  assert.deepEqual(getJoystickKnobOffset("center", size), { x: 0, y: 0 });
});

test("invalid inputs are rejected", () => {
  assert.throws(() => classifyJoystickTouch(NaN, 10, 200), RangeError);
  assert.throws(() => classifyJoystickTouch(10, Infinity, 200), RangeError);
  assert.throws(() => classifyJoystickTouch(10, 10, 0), RangeError);
  assert.throws(() => classifyJoystickTouch(10, 10, -3), RangeError);
  assert.throws(() => classifyJoystickTouch(10, 10, NaN), RangeError);
  assert.throws(
    () => transitionJoystickDetent("center", "up-left" as unknown as Direction),
    RangeError,
  );
  assert.throws(
    () => getJoystickKnobOffset("up-left" as unknown as JoystickDetent, 200),
    RangeError,
  );
  assert.throws(() => getJoystickDetentGeometry(0), RangeError);
});

test("rapid presses: latest wins, dedupe bubbles to front, buffer capped at 3", () => {
  const state = playingState();
  const grid = openGrid();
  const startCol = state.pac.col;
  applyInput(state, "up");
  applyInput(state, "left");
  applyInput(state, "down");
  applyInput(state, "up"); // dedupe: up bubbles to front
  applyInput(state, "right"); // newest; cap drops oldest
  assert.deepEqual(state.pacDirBuffer, ["right", "up", "down"]);
  assert.equal(state.pacQueuedDir, "right");
  step(state, grid);
  assert.equal(state.pacDir, "right", "newest buffered turn applies");
  assert.deepEqual(state.pacDirBuffer, []);
  assert.equal(state.pacQueuedDir, null);
  assert.equal(state.pac.col, startCol + 1, "pac advanced one cell to the right");
});

test("blocked newest input does not fall through to older buffered input", () => {
  const state = playingState();
  const grid = openGrid();
  state.pacDir = "right";
  const startCol = state.pac.col;
  // Wall directly below pac; cell above stays open.
  grid[state.pac.row + 1][state.pac.col] = {
    ...grid[state.pac.row + 1][state.pac.col],
    type: "wall",
  };
  applyInput(state, "up"); // older, legal
  applyInput(state, "down"); // newest, blocked by wall
  step(state, grid);
  assert.equal(state.pacDir, "right", "older legal turn must not fall through");
  assert.deepEqual(state.pacDirBuffer, ["down", "up"], "buffer retained, newest first");
  assert.equal(state.pacQueuedDir, "down");
  assert.equal(state.pac.col, startCol + 1, "pac keeps current direction");
  // Once the newest direction becomes legal, it applies and clears the buffer.
  grid[state.pac.row][state.pac.col + 1] = grid[state.pac.row][state.pac.col + 1];
  grid[state.pac.row + 1][state.pac.col] = {
    ...grid[state.pac.row + 1][state.pac.col],
    type: "dot",
  };
  step(state, grid);
  assert.equal(state.pacDir, "down", "latest detent applies once legal");
  assert.deepEqual(state.pacDirBuffer, []);
});

test("mid-tick turn: perpendicular waits for alpha~0, reversal is immediate", () => {
  const state = playingState();
  const grid = openGrid();
  state.pacDir = "right";
  const startRow = state.pac.row;
  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0.5); // mid-slide: must wait
  assert.equal(state.pacDir, "right");
  assert.deepEqual(state.pacDirBuffer, ["up"]);
  assert.equal(state.pacMidTickTurn, false);
  tryMidTickTurn(state, grid, 0); // landed on cell: turn now
  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pacDirBuffer, []);
  assert.equal(state.pacQueuedDir, null);
  assert.equal(state.pacMidTickTurn, true);
  step(state, grid);
  assert.equal(state.pac.row, startRow - 1, "mid-tick turn owns the upcoming step");
  assert.deepEqual(state.pacDirBuffer, []);

  const rev = playingState();
  rev.pacDir = "right";
  applyInput(rev, "left");
  tryMidTickTurn(rev, grid, 0.9); // instant reversal even mid-slide
  assert.equal(rev.pacDir, "left");
  assert.deepEqual(rev.pacDirBuffer, []);
  assert.equal(rev.pacMidTickTurn, true);
});

test("same-direction latest input suppresses an older perpendicular buffered turn", () => {
  const state = playingState();
  const grid = openGrid();
  state.pacDir = "right";
  const startCol = state.pac.col;
  applyInput(state, "up"); // older perpendicular
  applyInput(state, "right"); // latest, same as current direction
  assert.deepEqual(state.pacDirBuffer, ["right", "up"]);
  tryMidTickTurn(state, grid, 0); // want === pacDir: no-op, buffer untouched
  assert.deepEqual(state.pacDirBuffer, ["right", "up"]);
  step(state, grid);
  assert.equal(state.pacDir, "right");
  assert.deepEqual(state.pacDirBuffer, [], "older perpendicular dropped, not applied");
  assert.equal(state.pac.col, startCol + 1);
});

test("applyInput is a no-op outside playing phase (paused/game-over/queued callbacks)", () => {
  for (const phase of ["paused", "gameOver", "dying", "levelIntro", "levelClear"] as const) {
    const state = createGame(1);
    state.phase = phase;
    state.pacDirBuffer = ["left"];
    state.pacQueuedDir = "left";
    state.pacMidTickTurn = true;
    applyInput(state, "up");
    assert.deepEqual(state.pacDirBuffer, ["left"], `${phase}: buffer untouched`);
    assert.equal(state.pacQueuedDir, "left", `${phase}: queued dir untouched`);
    assert.equal(state.pacMidTickTurn, true, `${phase}: mid-tick flag untouched`);
  }
  // Control: playing phase accepts input.
  const ok = playingState();
  applyInput(ok, "up");
  assert.deepEqual(ok.pacDirBuffer, ["up"]);
});
