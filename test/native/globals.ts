// Test helper (Doug, Brief 1 prep): RN globals read at module-load time
// (app/config/app-config.ts checks __DEV__). Import this BEFORE anything that
// imports app/src/api (directly or via app-config).
(globalThis as any).__DEV__ = false;
export {};
