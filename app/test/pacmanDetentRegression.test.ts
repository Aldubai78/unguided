import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyJoystickTouch } from "../src/pacman/joystick.ts";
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

function openGrid() {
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
