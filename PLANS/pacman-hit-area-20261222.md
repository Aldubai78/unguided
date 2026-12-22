# Pac-Man joystick enlarged hit area — 2026-12-22

TRIAGE: REVIEWED — enlarged joystick touch targets; gesture/input race implications; env: OK

Allen approved enlarging the finger contact area while keeping the visible joystick unchanged.

Plan:
1. Preserve the existing visual-target classifier for compatibility with independent probes.
2. Add a separate enlarged hit classifier (0.16 × size radius vs 0.11 visual radius) and use it in PacManJoystick.
3. Add regression tests for enlarged boundaries, dead space, non-overlap, tiny sizes, and invalid input.
4. Run the full test/typecheck/probe gate, then two fresh adversarial reviews before APK rebuild/install.

Backups: app/dougs_backups/2026-12-22/pacman-joystick-hitarea-pre/
