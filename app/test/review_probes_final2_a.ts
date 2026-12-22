// Independent adversarial review probes — Pac-Man discrete detent joystick (final2-a).
// Reviewer: independent subagent. Requirements under test (from review brief):
//  - latest detent priority: older buffered input must NOT override it or
//    instant-reverse it, including blocked and same-direction cases
//  - fresh instant reversals and single buffered turns still work
//  - dead space retains detent; release/termination recenters only the knob
//    (no direction event => Pac-Man continues)
//  - one direction event per detent change
//  - very small / large finite sizes and boundaries are safe
// Each test asserts the REQUIRED behavior; a failure is a finding (repro).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickTouch,
  getJoystickDetentGeometry,
  getJoystickKnobOffset,
  transitionJoystickDetent,
} from "../src/pacman/joystick.ts";
import {
  applyInput,
  createGame,
  createGrid,
  step,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";
import type { Cell } from "../src/pacman/maze.ts";
import type { Direction, GameState } from "../src/pacman/types.ts";

function openGrid(): Cell[][] {
  return createGrid().map((row) =>
    row.map((cell) => ({ ...cell, type: "path" as const })),
  );
}

function playingState(
  col = 10,
  row = 10,
  pacDir: Direction = "right",
): GameState {
  const state = createGame(1);
  state.phase = "playing";
  state.ghosts = [];
  state.pelletsLeft = 999; // avoid levelClear
  state.pac = { col, row };
  state.pacPrev = { col, row };
  state.pacDir = pacDir;
  state.pacQueuedDir = null;
  state.pacDirBuffer = [];
  state.pacMidTickTurn = false;
  return state;
}

// ── Engine: latest-detent priority ──────────────────────────────────────

test("older buffered opposite cannot reverse a just-applied mid-tick turn (turn + step)", () => {
  const grid = openGrid();
  const state = playingState(10, 10, "right");

  applyInput(state, "up");
  applyInput(state, "down"); // newest = down; older = up (opposite of down)
  assert.deepEqual(state.pacDirBuffer, ["down", "up"]);

  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "down"); // turned to newest
  assert.equal(state.pacMidTickTurn, true);

  // A second mid-tick check must NOT reverse to the older "up" (opposite of down).
  tryMidTickTurn(state, grid, 0.5);
  assert.equal(state.pacDir, "down", "older opposite must not reverse the turn");

  step(state, grid);
  assert.equal(state.pacDir, "down");
  assert.deepEqual(state.pac, { col: 10, row: 11 });
  assert.deepEqual(state.pacDirBuffer, [], "older entry must be cleared, not linger");

  // After the step, buffer is empty, so nothing can reverse later.
  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "down");
});

test("reversal is driven only by the newest input; an older opposite never reverses", () => {
  const grid = openGrid();
  const state = playingState(10, 10, "right");

  applyInput(state, "left"); // opposite of right (older)
  applyInput(state, "up"); // newest = up
  assert.deepEqual(state.pacDirBuffer, ["up", "left"]);

  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up", "newest 'up' turns; older 'left' must not reverse");

  step(state, grid);
  assert.deepEqual(state.pac, { col: 10, row: 9 });
});

test("same-direction latest with walkable ahead keeps current direction (latest priority)", () => {
  const grid = openGrid();
  const state = playingState(10, 10, "right");

  applyInput(state, "up"); // older pending turn
  applyInput(state, "right"); // newest = current direction
  assert.deepEqual(state.pacDirBuffer, ["right", "up"]);

  tryMidTickTurn(state, grid, 0);
  step(state, grid);

  assert.equal(state.pacDir, "right", "latest (same) direction wins");
  assert.deepEqual(state.pac, { col: 11, row: 10 });
});

test("fresh instant reversal still works (bypasses alpha gate)", () => {
  const grid = openGrid();
  const state = playingState(10, 10, "right");

  applyInput(state, "left"); // opposite of right
  tryMidTickTurn(state, grid, 0.5); // mid-slide reversal is allowed
  assert.equal(state.pacDir, "left");

  step(state, grid);
  assert.deepEqual(state.pac, { col: 9, row: 10 });
});

test("single buffered turn still works", () => {
  const grid = openGrid();
  const state = playingState(10, 10, "right");

  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up");

  step(state, grid);
  assert.deepEqual(state.pac, { col: 10, row: 9 });
});

test("blocked forward + fresh opposite reverses (escape) and drops older entry", () => {
  const grid = openGrid();
  grid[10][11].type = "wall"; // ahead (right) blocked
  const state = playingState(10, 10, "right");

  applyInput(state, "down"); // older
  applyInput(state, "left"); // newest = opposite of right
  assert.deepEqual(state.pacDirBuffer, ["left", "down"]);

  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "left", "fresh reversal works despite blocked forward");

  step(state, grid);
  assert.deepEqual(state.pac, { col: 9, row: 10 });
  assert.deepEqual(state.pacDirBuffer, [], "older 'down' dropped, must not override");
});

// ── Joystick pure functions: detent semantics ──────────────────────────

test("dead space retains detent and emits no direction event", () => {
  assert.deepEqual(transitionJoystickDetent("left", null), {
    detent: "left",
    directionEvent: null,
  });
  assert.deepEqual(transitionJoystickDetent("center", null), {
    detent: "center",
    directionEvent: null,
  });
});

test("release recenters the knob only (center offset is zero)", () => {
  assert.deepEqual(getJoystickKnobOffset("center", 200), { x: 0, y: 0 });
});

test("one direction event per actual detent change (no duplicates)", () => {
  assert.deepEqual(transitionJoystickDetent("center", "up"), {
    detent: "up",
    directionEvent: "up",
  });
  // Re-touching the same target: no duplicate event.
  assert.deepEqual(transitionJoystickDetent("up", "up"), {
    detent: "up",
    directionEvent: null,
  });
  // Dead space after a detent: retains, no event.
  assert.deepEqual(transitionJoystickDetent("up", null), {
    detent: "up",
    directionEvent: null,
  });
  // Move to a different target: exactly one new event.
  assert.deepEqual(transitionJoystickDetent("up", "down"), {
    detent: "down",
    directionEvent: "down",
  });
});

// ── Hit-testing: boundaries and extreme sizes ──────────────────────────

test("center stays dead and nothing throws for tiny/huge finite sizes", () => {
  const sizes = [1e-10, Number.MIN_VALUE, 1, 200, 1e6, Number.MAX_VALUE / 4];
  for (const size of sizes) {
    const center = size / 2;
    assert.equal(
      classifyJoystickTouch(center, center, size),
      null,
      `center must remain dead at size=${size}`,
    );
  }
});

test("target center still classifies at a normal size (sanity)", () => {
  const size = 200;
  const g = getJoystickDetentGeometry(size);
  const c = size / 2;
  assert.equal(classifyJoystickTouch(c + g.directionTargetOffset, c, size), "right");
  assert.equal(classifyJoystickTouch(c, c - g.directionTargetOffset, size), "up");
});

test("touch target boundary is inclusive, just outside is dead", () => {
  const size = 200;
  const g = getJoystickDetentGeometry(size);
  const c = size / 2;
  const upY = c - g.directionTargetOffset; // up target center y
  const r = g.directionTargetRadius;
  assert.equal(classifyJoystickTouch(c, upY + r, size), "up"); // exactly on edge
  assert.equal(classifyJoystickTouch(c, upY + r + 0.001, size), null); // just outside
});
