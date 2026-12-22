import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("PacMan disables native-stack swipe-back so joystick swipes stay in game", () => {
  const src = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const pacManScreen = src.match(/<Stack\.Screen\s+name="PacMan"[\s\S]*?\/>/);
  assert.ok(pacManScreen, "PacMan stack screen exists");
  assert.match(pacManScreen[0], /gestureEnabled:\s*false/);
});
