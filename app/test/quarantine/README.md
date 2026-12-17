# Quarantined test suites

## timerAudio.test.ts (quarantined 2026-12-17, test-net cleanup mission)
Root cause: importing src/timerAudio pulls in react-native, whose index.js uses
Flow syntax (`import typeof * as ReactNativePublicAPI from './index.js.flow'`).
Bare Node's type-stripping cannot parse Flow — only Babel can. Any suite touching
react-native/expo-audio needs the jest+RN-preset mock layer, which is out of scope
for the native `node --test` runner (mission decision 2026-12-17, Allen option C).

To revive: either (a) a jest+babel preset setup with RN mocks, or (b) refactor
timerAudio so its pure scheduling logic (windup/setScheduler) is importable without
the RN-dependent surface, and test that layer natively.

NOT deleted — Allen's rule: nothing gets deleted without an explicit go.
