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
  createGrid,
  step,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";
import type { Direction } from "../src/pacman/types.ts";

const SIZE = 200;
const DIRECTIONS: readonly Direction[] = ["right", "down", "left", "up"];

function targetPoint(direction: Direction, size = SIZE) {
  const geometry = getJoystickDetentGeometry(size);
  const center = size / 2;
  switch (direction) {
    case "right":
      return { x: center + geometry.directionTargetOffset, y: center };
    case "down":
      return { x: center, y: center + geometry.directionTargetOffset };
    case "left":
      return { x: center - geometry.directionTargetOffset, y: center };
    case "up":
      return { x: center, y: center - geometry.directionTargetOffset };
  }
}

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

test("probe: every fixed cardinal target hits and center/dead space does not", () => {
  for (const direction of DIRECTIONS) {
    const point = targetPoint(direction);
    assert.equal(classifyJoystickTouch(point.x, point.y, SIZE), direction);
  }
  assert.equal(classifyJoystickTouch(SIZE / 2, SIZE / 2, SIZE), null);
  assert.equal(classifyJoystickTouch(150, 150, SIZE), null);
  assert.equal(classifyJoystickTouch(9, 100, SIZE), null);
});

test("probe: target boundaries are inclusive without leaking outside", () => {
  for (const direction of DIRECTIONS) {
    const point = targetPoint(direction);
    const radius = getJoystickDetentGeometry(SIZE).directionTargetRadius;
    assert.equal(
      classifyJoystickTouch(point.x + radius, point.y, SIZE),
      direction,
    );
    assert.equal(
      classifyJoystickTouch(point.x + radius + 0.001, point.y, SIZE),
      null,
    );
  }
});

test("probe: center remains dead for very small positive sizes", () => {
  for (const size of [1e-10, 1e-20, Number.MIN_VALUE]) {
    assert.equal(
      classifyJoystickTouch(size / 2, size / 2, size),
      null,
      `center must not select a cardinal at size=${size}`,
    );
  }
});

test("probe: dead space retains detent and duplicate targets emit no event", () => {
  let detent: JoystickDetent = "center";
  const events: Direction[] = [];
  const touch = (direction: Direction | null) => {
    const transition = transitionJoystickDetent(detent, direction);
    detent = transition.detent;
    if (transition.directionEvent !== null) events.push(transition.directionEvent);
  };

  touch("left");
  touch(null);
  touch("left");
  touch("up");
  touch(null);
  touch("up");

  assert.equal(detent, "up");
  assert.deepEqual(events, ["left", "up"]);
});

test("probe: all detent changes are discrete and knob offsets have no analog distance", () => {
  const geometry = getJoystickDetentGeometry(SIZE);
  for (const direction of DIRECTIONS) {
    const transition = transitionJoystickDetent("center", direction);
    assert.deepEqual(transition, { detent: direction, directionEvent: direction });
    const offset = getJoystickKnobOffset(direction, SIZE);
    const axis = direction === "left" || direction === "right" ? "x" : "y";
    const other = axis === "x" ? "y" : "x";
    assert.equal(offset[other], 0);
    assert.equal(
      Math.abs(offset[axis]),
      geometry.knobTravel,
      `${direction} must use the fixed detent travel`,
    );
  }
  assert.deepEqual(getJoystickKnobOffset("center", SIZE), { x: 0, y: 0 });
});

test("probe: component wires release/termination to visual reset", () => {
  const source = readFileSync(
    new URL("../components/PacManJoystick.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /onPanResponderRelease:\s*resetGesture/);
  assert.match(source, /onPanResponderTerminate:\s*resetGesture/);
  assert.match(source, /activeDirectionRef\.current = null/);
  assert.match(source, /setActiveDirection\(null\)/);
  assert.match(source, /toValue:\s*\{\s*x:\s*0,\s*y:\s*0\s*\}/);
});

test("probe: detent events feed the engine buffer and produce movement", () => {
  const state = playingState();
  const grid = openGrid();
  state.pacDir = "left";
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;

  // left entry, dead-space retention, then up entry: only the two entries emit.
  applyInput(state, "left");
  applyInput(state, "up");
  assert.deepEqual(state.pacDirBuffer, ["up", "left"]);

  tryMidTickTurn(state, grid, 0);
  assert.equal(state.pacDir, "up");
  assert.deepEqual(state.pacDirBuffer, ["left"]);
  const before = { ...state.pac };
  step(state, grid);
  assert.deepEqual(
    { direction: state.pacDir, ...state.pac },
    { direction: "up", col: before.col, row: before.row - 1 },
  );
});
