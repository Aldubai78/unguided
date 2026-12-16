// Test fake: expo-sqlite is only used on the NATIVE path (platform.ts).
// Headless tests run the web shim, so this module only needs to exist for
// resolution and export the symbols that are imported from it.
export function openDatabaseSync(): never {
  throw new Error("expo-sqlite native path is unavailable in headless tests");
}

export type SQLiteDatabase = unknown;
