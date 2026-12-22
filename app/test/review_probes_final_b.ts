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

const SIZE = 200;
const DELTAS: Record<Direction, readonly [number, number]> = {
  right: [1, 0],
  down: [0, 1],
  left: [-1, 0],
  up: [0, -1],
};

function targetPoint(direction: Direction, size = SIZE) {
  const geometry = getJoystickDetentGeometry(size);
  const center = size / 2;
  const offset = geometry.directionTargetOffset;
  switch (direction) {
    case "right":
      return { x: center + offset, y: center };
    case "down":
      return { x: center, y: center + offset };
    case "left":
      return { x: center - offset, y: center };
    case "up":
      return { x: center, y: center - offset };
  }
}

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

function walkable(grid: Cell[][], col: number, row: number, direction: Direction) {
  const [dc, dr] = DELTAS[direction];
  const cell = grid[row + dr]?.[col + dc];
  return cell !== undefined && cell.type !== "wall" && cell.type !== "ghostDoor";
}

function intersectionWith(
  grid: Cell[][],
  directions: readonly Direction[],
): { col: number; row: number } {
  for (let row = 1; row < grid.length - 1; row++) {
    for (let col = 1; col < grid[row].length - 1; col++) {
      if (directions.every((direction) => walkable(grid, col, row, direction))) {
        return { col, row };
      }
    }
  }
  throw new Error("test maze has no requested intersection");
}

test("detent targets are cardinal-only and events are edge-triggered", () => {
  const directions: Direction[] = ["left", "up", "down", "right"];
  for (const direction of directions) {
    const point = targetPoint(direction);
    assert.equal(classifyJoystickTouch(point.x, point.y, SIZE), direction);
    assert.deepEqual(getJoystickKnobOffset(direction, SIZE), {
      x: direction === "left" ? -getJoystickDetentGeometry(SIZE).knobTravel : direction === "right" ? getJoystickDetentGeometry(SIZE).knobTravel : 0,
      y: direction === "up" ? -getJoystickDetentGeometry(SIZE).knobTravel : direction === "down" ? getJoystickDetentGeometry(SIZE).knobTravel : 0,
    });
  }
  for (const [x, y] of [
    [SIZE / 2, SIZE / 2],
    [SIZE * 0.75, SIZE * 0.75],
    [SIZE * 0.25, SIZE * 0.25],
  ]) {
    assert.equal(classifyJoystickTouch(x, y, SIZE), null);
  }

  let detent: JoystickDetent = "center";
  const events: Direction[] = [];
  for (const direction of ["left", null, "left", "up", "up"] as const) {
    const touched = direction === null ? null : classifyJoystickTouch(
      targetPoint(direction).x,
      targetPoint(direction).y,
      SIZE,
    );
    const transition = transitionJoystickDetent(detent, touched);
    detent = transition.detent;
    if (transition.directionEvent !== null) events.push(transition.directionEvent);
  }
  assert.deepEqual(events, ["left", "up"]);
  assert.deepEqual(getJoystickKnobOffset("center", SIZE), { x: 0, y: 0 });
});

test("a successful latest mid-tick detent is not overridden in the same step", () => {
  const grid = openGrid();
  const start = intersectionWith(grid, ["left", "up", "right"]);
  const state = playingState();
  state.pac = { ...start };
  state.pacPrev = { ...start };
  state.pacDir = "right";

  applyInput(state, "left");
  applyInput(state, "up");
  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up");
  step(state, grid);

  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pac, { col: start.col, row: start.row - 1 });
});

test("buffered turns and instant reversals retain their behavior", () => {
  const grid = openGrid();
  const start = intersectionWith(grid, ["left", "up", "right"]);
  const buffered = playingState();
  buffered.pac = { ...start };
  buffered.pacPrev = { ...start };
  buffered.pacDir = "right";
  applyInput(buffered, "up");
  step(buffered, grid);
  assert.equal(buffered.pacDir, "up");
  assert.deepEqual(buffered.pac, { col: start.col, row: start.row - 1 });

  const reversal = playingState();
  reversal.pac = { ...start };
  reversal.pacPrev = { ...start };
  reversal.pacDir = "right";
  applyInput(reversal, "left");
  tryMidTickTurn(reversal, grid, 0.5);
  assert.equal(reversal.pacDir, "left");
  step(reversal, grid);
  assert.equal(reversal.pacDir, "left");
  assert.deepEqual(reversal.pac, { col: start.col - 1, row: start.row });
});

test("an older buffered turn cannot override the latest same-direction detent in one step", () => {
  const grid = openGrid();
  const start = { col: 10, row: 10 };
  const rightCell = grid[start.row][start.col + 1];
  assert.ok(rightCell);
  rightCell.type = "wall";
  assert.ok(walkable(grid, start.col, start.row, "left"));

  const state = playingState();
  state.pac = { ...start };
  state.pacPrev = { ...start };
  state.pacDir = "right";

  // The joystick's latest detent is right (already Pac-Man's facing direction),
  // while left is an older buffered press. The right cell is blocked.
  applyInput(state, "left");
  applyInput(state, "right");
  assert.deepEqual(state.pacDirBuffer, ["right", "left"]);
  tryMidTickTurn(state, grid, 0);
  step(state, grid);

  assert.equal(
    state.pacDir,
    "right",
    "the older left buffer overrode the latest right detent in the same step",
  );
  assert.deepEqual(state.pac, start);
});
