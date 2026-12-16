// Test fake (Doug, Brief 1 prep): in-memory expo-secure-store for headless api.ts tests.
const mem = new Map<string, string>();
export async function getItemAsync(key: string): Promise<string | null> {
  return mem.has(key) ? (mem.get(key) as string) : null;
}
export async function setItemAsync(key: string, value: string): Promise<void> {
  mem.set(key, value);
}
export async function deleteItemAsync(key: string): Promise<void> {
  mem.delete(key);
}
