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

function targetPoint(direction: Direction) {
  const geometry = getJoystickDetentGeometry(SIZE);
  const center = SIZE / 2;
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

test("detent probe: left survives dead space and only up target emits up", () => {
  let detent: JoystickDetent = "center";
  const events: Direction[] = [];
  const touch = (direction: Direction | null) => {
    const point = direction ? targetPoint(direction) : { x: SIZE / 2, y: SIZE / 2 };
    const touched = direction
      ? classifyJoystickTouch(point.x, point.y, SIZE)
      : classifyJoystickTouch(point.x, point.y, SIZE);
    const transition = transitionJoystickDetent(detent, touched);
    detent = transition.detent;
    if (transition.directionEvent) events.push(transition.directionEvent);
  };

  touch("left");
  assert.equal(detent, "left");
  touch(null); // center/dead space must not clear the held detent
  assert.equal(detent, "left");
  touch("up");
  assert.equal(detent, "up");
  assert.deepEqual(events, ["left", "up"]);
  const upOffset = getJoystickKnobOffset(detent, SIZE);
  assert.equal(upOffset.x, 0);
  assert.ok(Math.abs(upOffset.y + getJoystickDetentGeometry(SIZE).knobTravel) < 1e-9);
  assert.deepEqual(getJoystickKnobOffset("center", SIZE), { x: 0, y: 0 });
});

function walkable(grid: Cell[][], col: number, row: number, direction: Direction) {
  const [dc, dr] = DELTAS[direction];
  const cell = grid[row + dr]?.[col + dc];
  return cell !== undefined && cell.type !== "wall" && cell.type !== "ghostDoor";
}

test("engine probe: left -> up detent must not let stale left input override up", () => {
  const grid = createGrid();
  let start: { col: number; row: number } | null = null;
  for (let row = 1; row < grid.length - 1 && !start; row++) {
    for (let col = 1; col < grid[row].length - 1; col++) {
      if (
        walkable(grid, col, row, "up") &&
        walkable(grid, col, row, "left") &&
        walkable(grid, col, row, "right")
      ) {
        start = { col, row };
        break;
      }
    }
  }
  assert.ok(start, "test maze must contain an up/left/right intersection");

  const state = createGame();
  state.phase = "playing";
  state.ghosts = []; // isolate input/movement from ghost collisions
  state.pac = { ...start };
  state.pacPrev = { ...start };
  state.pacDir = "right";
  state.pacQueuedDir = null;
  state.pacDirBuffer = [];

  // PacManJoystick emits one event on each detent entry: left, then up.
  applyInput(state, "left");
  applyInput(state, "up");
  assert.deepEqual(state.pacDirBuffer, ["up", "left"]);

  // This is the screen loop's order at a cell boundary: mid-tick turn, then tick.
  tryMidTickTurn(state, grid, 0);
  step(state, grid);

  assert.equal(
    state.pacDir,
    "up",
    `stale left input overrode the latest up detent from ${JSON.stringify(start)}`,
  );
  assert.deepEqual(state.pac, { col: start.col, row: start.row - 1 });
});
