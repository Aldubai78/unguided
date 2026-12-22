import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickVector,
  JOYSTICK_GEOMETRY,
} from "../src/pacman/joystick.ts";
import {
  applyInput,
  createGame,
  tryMidTickTurn,
} from "../src/pacman/engine.ts";
import type { Direction } from "../src/pacman/types.ts";

const MAX_TRAVEL = 100;
const CARDINALS: readonly Direction[] = ["right", "down", "left", "up"];

function vectorAtAngle(angleDeg: number, radius: number) {
  const radians = (angleDeg * Math.PI) / 180;
  return { dx: Math.cos(radians) * radius, dy: Math.sin(radians) * radius };
}

function expectedDirection(angleDeg: number, radius: number): Direction | null {
  if (radius <= MAX_TRAVEL * JOYSTICK_GEOMETRY.centerDeadZoneRatio) {
    return null;
  }
  const distanceToCardinal = Math.min(
    ...[0, 90, 180, 270].map((cardinal) =>
      Math.abs(((angleDeg - cardinal + 540) % 360) - 180),
    ),
  );
  if (distanceToCardinal > JOYSTICK_GEOMETRY.cardinalActiveHalfAngleDeg + 1e-9) {
    return null;
  }
  return CARDINALS[Math.round(angleDeg / 90) % CARDINALS.length] ?? null;
}

test("probe: dense angular sweep preserves cardinal and diagonal dead zones", () => {
  for (let angle = 0; angle < 360; angle += 0.5) {
    for (const radius of [20.0001, 21, 50, 100, 1000]) {
      const { dx, dy } = vectorAtAngle(angle, radius);
      const reading = classifyJoystickVector(dx, dy, MAX_TRAVEL);
      assert.equal(
        reading.direction,
        expectedDirection(angle, radius),
        `angle=${angle}, radius=${radius}`,
      );
      assert.equal(
        reading.zone,
        reading.direction === null
          ? radius <= MAX_TRAVEL * JOYSTICK_GEOMETRY.centerDeadZoneRatio
            ? "center"
            : "dead"
          : "active",
        `zone mismatch at angle=${angle}, radius=${radius}`,
      );
    }
  }
});

test("probe: distance beyond the center dead zone does not change direction", () => {
  for (const angle of [0, 30, 45, 60, 90, 135, 180, 225, 270, 315, 330]) {
    const near = classifyJoystickVector(
      ...Object.values(vectorAtAngle(angle, 21)) as [number, number],
      MAX_TRAVEL,
    );
    const far = classifyJoystickVector(
      ...Object.values(vectorAtAngle(angle, 1000)) as [number, number],
      MAX_TRAVEL,
    );
    assert.deepEqual(far, near, `angle=${angle}`);
  }
});

test("probe: center boundary remains inclusive and invalid input is rejected", () => {
  assert.deepEqual(classifyJoystickVector(20, 0, MAX_TRAVEL), {
    zone: "center",
    direction: null,
  });
  assert.deepEqual(classifyJoystickVector(20.0001, 0, MAX_TRAVEL), {
    zone: "active",
    direction: "right",
  });
  for (const [dx, dy, travel] of [
    [Number.NaN, 0, MAX_TRAVEL],
    [0, Number.POSITIVE_INFINITY, MAX_TRAVEL],
    [1, 0, 0],
    [1, 0, -1],
    [1, 0, Number.NaN],
  ] as const) {
    assert.throws(() => classifyJoystickVector(dx, dy, travel), RangeError);
  }
});

test("probe: joystick input uses the existing newest-first buffer", () => {
  const state = createGame();
  state.phase = "playing";
  applyInput(state, "right");
  applyInput(state, "up");
  applyInput(state, "left");
  assert.deepEqual(state.pacDirBuffer, ["left", "up", "right"]);
  applyInput(state, "up");
  assert.deepEqual(state.pacDirBuffer, ["up", "left", "right"]);
  assert.equal(state.pacQueuedDir, "up");
  state.phase = "gameOver";
  applyInput(state, "down");
  assert.deepEqual(state.pacDirBuffer, ["up", "left", "right"]);
  assert.equal(state.pacQueuedDir, "up");
});

test("probe: existing mid-tick reversal still accepts the opposite buffered direction", () => {
  const state = createGame();
  state.phase = "playing";
  state.pacDir = "right";
  state.pacDirBuffer = [];
  state.pacQueuedDir = null;
  applyInput(state, "left");
  tryMidTickTurn(state, [], 0.5);
  assert.equal(state.pacDir, "left");
  assert.deepEqual(state.pacDirBuffer, []);
  assert.equal(state.pacQueuedDir, null);
});
