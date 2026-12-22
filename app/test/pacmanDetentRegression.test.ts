import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyJoystickTouch } from "../src/pacman/joystick.ts";
import type { Cell } from "../src/pacman/maze.ts";
import {
  applyInput,
  createGame,
  createGrid,
  step,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";

function playingState() {
  const state = createGame(1);
  state.phase = "playing";
  state.ghosts = [];
  state.pelletsLeft = 999;
  return state;
}

function openGrid(): Cell[][] {
  return createGrid().map((row) =>
    row.map((cell) => ({ ...cell, type: "dot" as const })),
  );
}

test("tiny sizes keep the center dead instead of hitting a cardinal", () => {
  for (const size of [1e-10, 1e-20, Number.MIN_VALUE]) {
    const center = size / 2;
    assert.equal(
      classifyJoystickTouch(center, center, size),
      null,
      `center must remain dead at size=${size}`,
    );
  }
});

test("latest mid-tick detent is not overridden by an older buffered input", () => {
  const state = playingState();
  const grid = openGrid();
  state.pacDir = "left";
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;

  applyInput(state, "left");
  applyInput(state, "up");
  assert.deepEqual(state.pacDirBuffer, ["up", "left"]);

  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pacDirBuffer, ["left"]);

  const before = { ...state.pac };
  step(state, grid);
  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pac, { col: before.col, row: before.row - 1 });
});

test("mid-tick reversal also clears stale older buffered inputs", () => {
  const state = playingState();
  const grid = openGrid();
  state.pacDir = "right";
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;

  applyInput(state, "up");
  applyInput(state, "left");
  assert.deepEqual(state.pacDirBuffer, ["left", "up"]);

  tryMidTickTurn(state, grid, 0.5);
  assert.equal(state.pacDir, "left");
  assert.deepEqual(state.pacDirBuffer, ["up"]);

  const before = { ...state.pac };
  step(state, grid);
  assert.equal(state.pacDir, "left");
  assert.deepEqual(state.pac, { col: before.col - 1, row: before.row });
});

test("blocked latest detent does not fall through to older buffered input", () => {
  const grid = openGrid();
  const state = playingState();
  state.pac = { col: 10, row: 10 };
  state.pacPrev = { col: 10, row: 10 };
  state.pacDir = "right";
  grid[9][10].type = "wall";

  applyInput(state, "down");
  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0);
  step(state, grid);

  assert.equal(state.pacDir, "right");
  assert.deepEqual(state.pac, { col: 11, row: 10 });
  assert.equal(state.pacDirBuffer[0], "up");
});

test("stale opposite input cannot reverse a mid-tick detent before the step", () => {
  const grid = openGrid();
  const state = playingState();
  state.pacDir = "right";

  applyInput(state, "down");
  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up");
  tryMidTickTurn(state, grid, 0.5);
  assert.equal(state.pacDir, "up");
});

test("same-direction latest detent does not release an older blocked turn", () => {
  const grid = openGrid();
  const state = playingState();
  state.pac = { col: 10, row: 10 };
  state.pacPrev = { col: 10, row: 10 };
  state.pacDir = "right";
  grid[10][11].type = "wall";

  applyInput(state, "left");
  applyInput(state, "right");
  tryMidTickTurn(state, grid, 0);
  step(state, grid);

  assert.equal(state.pacDir, "right");
  assert.deepEqual(state.pac, { col: 10, row: 10 });
});

test("fresh input after a mid-tick turn supersedes the pending turn", () => {
  const grid = openGrid();
  const state = playingState();
  state.pacDir = "right";

  applyInput(state, "down");
  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up");
  applyInput(state, "down");
  tryMidTickTurn(state, grid, 0.5);
  assert.equal(state.pacDir, "down");
});
