# Release Gate — Unguided (established 2026-12-17, test-net cleanup mission)

## The gate
Before ANY APK/AAB build or release promotion:
1. `npx tsc --noEmit` — clean
2. `npm test` — green
No exceptions without Allen's explicit go, recorded in the commit.

## Runner
Native `node --test` (Node 26 type-stripping). **No jest, no new dependencies.**
Decision 2026-12-17: Allen option C (zero-dep native path over tsx install).
Test-file imports carry explicit `.ts` extensions (ESM requirement); app code
untouched (v1.1.2 APK/repo sync stays pristine — mission decision 4a).

## Suite registry
- `test/*.test.ts` — active suites (all picked up by the `npm test` glob — run it for the
  live count; baseline 2026-12-17: 77 tests + PBKDF2 oracle 4/4, green)
- `test/quarantine/` — suites with documented reasons (README.md there):
  - timerAudio: RN Flow-syntax wall (`import typeof` in react-native/index.js);
    needs jest+RN-preset mocks or an RN-free pure layer to test. NOT deleted.
- `src/__tests__/pbkdf2-verify.ts` — oracle script (own pass/fail counters,
  exits non-zero on failure), wired into `npm test` via the hook.

## Resolver hook (phase 3 — DONE 2026-12-17)
`test/ts-hooks.mjs` + `test/register-hooks.mjs` (test-only, zero app code):
- extensionless/`.js` relative imports inside app src -> `.ts` resolution
  (unblocks src/pacman/engine.ts -> ./maze, src/pbkdf2.ts -> ./sha256)
- bare `expo-modules-core` -> existing test stub (requireOptionalNativeModule
  returns null = pure-TS fallback path under node)
Usage: `node --import ./test/register-hooks.mjs --test test/*.test.ts`.
--import propagates to node --test child processes (verified).

## History
Pre-mission state (2026-12-17): no jest config existed; `npx jest` defaults
vacuumed backups/stubs/node:test files into "failed to run" noise; the "6 passing
tests" were the pbkdf2 oracle misidentified as a jest suite. 9 node:test suites had
never been runnable. Mission final state: **68/68 suite tests green (8 suites) +
oracle 4/4 + tsc exit 0**; timerAudio quarantined (documented); zero new deps;
zero app-code changes. Commit chain: b18149f -> 6d842fb -> phase-3 resolver-hook
commit (see `git log`, 2026-12-17).
