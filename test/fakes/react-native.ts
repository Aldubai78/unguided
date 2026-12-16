// Test fake: minimal react-native surface for headless localStore tests.
// Only what app/src/db/platform.ts and app/src/localStore.ts touch:
// Platform.OS (selected as "web" so the in-memory web shim is used).
export const Platform = {
  OS: "web" as string,
  select: (obj: Record<string, unknown>): unknown =>
    (obj as Record<string, unknown>).web ?? (obj as Record<string, unknown>).default,
};
