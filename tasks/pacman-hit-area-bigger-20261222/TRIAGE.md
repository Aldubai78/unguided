# Triage — Pac-Man hit area, second size increase

TRIAGE: DIRECT — Allen explicitly said “triage overide direct” and “go” on 2026-12-22.

Otherwise-reviewed trigger: UI/input gesture change with dead-space and timing invariants.

Plan: back up touched files; increase only the invisible hit radius from 0.16 to
0.2327272727272727 (the same +45.45% as 0.11 -> 0.16); update expectations;
run author tests, review probes, and TypeScript; build and install a local test APK.
Visible button/knob geometry stays unchanged. No NAS deploy, GitHub push, or publish.
