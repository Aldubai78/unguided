# Triage — Pac-Man Expo Go swipe-back isolation

TRIAGE: DIRECT — small navigation gesture-isolation fix.

Symptom: on iPad Expo Go, horizontal joystick swipes trigger native-stack
swipe-back and return to Snake. Plan: disable `gestureEnabled` only for the
PacMan stack screen, add a source regression check, run tests/tsc, and let Expo
Go hot-reload for device verification. No APK/NAS/Git push.
