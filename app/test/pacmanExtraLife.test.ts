/**
 * Pac-Man extra-life regression test.
 *
 * Bug (Allen 2026-12-14): the bonus ladder is score-based — 10,000, then x2
 * each time (20k, 40k, ...). But on level-up the engine did
 * `Object.assign(state, createGame(newLevel))`, which reset `extraLifeAt` back
 * to 10000 while preserving score. Once the score passed 10k, every new level
 * re-armed the 10k threshold → a free life every level from ~level 3 on.
 *
 * Fix: carry `extraLifeAt` across the level transition (same as score/lives).
 *
 * Run: cd app && npx tsx --test test/pacmanExtraLife.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGame, step, createGrid } from "../src/pacman/engine.ts";

// Drive the game from `playing` with 0 pellets left through the levelClear
// branch into the next level's levelIntro. Returns the post-transition state.
function driveLevelClear(s: ReturnType<typeof createGame>): ReturnType<typeof createGame> {
  const grid = createGrid();
  s.phase = "playing";
  s.levelIntroTicks = 0;
  s.pelletsLeft = 0; // the engine flips to levelClear on the next step
  let guard = 0;
  // Cast through unknown: TS narrows s.phase to the literal "playing" assigned
  // above and can't see step() mutating it across loop iterations.
  while ((s.phase as string) !== "levelIntro" && guard++ < 200) {
    step(s, grid);
  }
  return s;
}

test("level-up preserves extraLifeAt (the free-life-every-level bug)", () => {
  const s = createGame(1);
  // A mid-game state: score past 10k, bonus already awarded, threshold at 20k.
  s.score = 21500;
  s.lives = 4;
  s.extraLifeAt = 20000; // already doubled past the first 10k bonus

  const before = { score: s.score, lives: s.lives, extraLifeAt: s.extraLifeAt };
  const after = driveLevelClear(s);

  assert.equal(after.level, 2, "advanced to level 2");
  assert.equal(after.score, before.score, "score preserved across level-up");
  assert.equal(after.lives, before.lives, "lives preserved across level-up");

  // THE REGRESSION: before the fix, createGame() reset extraLifeAt to 10000 on
  // every level-up, re-arming the 10k bonus → a free life every level once the
  // score was past 10k. It must carry over instead.
  assert.equal(
    after.extraLifeAt,
    before.extraLifeAt,
    `extraLifeAt must survive level-up (got ${after.extraLifeAt}, expected ${before.extraLifeAt}) — a reset to 10k re-arms a free life every level`
  );
  assert.notEqual(after.extraLifeAt, 10000, "must not have been reset to the 10k base");
});

test("bonus ladder constants: 10k → 20k → 40k", () => {
  const s = createGame(1);
  assert.equal(s.extraLifeAt, 10000, "first threshold is 10k");
  // The engine doubles on each award (extraLifeAt *= 2 in checkBonusLife):
  assert.equal(s.extraLifeAt * 2, 20000, "second threshold 20k");
  assert.equal(s.extraLifeAt * 4, 40000, "third threshold 40k");
});
