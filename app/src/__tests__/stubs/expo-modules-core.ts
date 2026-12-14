// TEST STUB — bare-Node byte-identity harness only.
// Maps 'expo-modules-core' via tsconfig paths so tsx doesn't load the real
// module (its .native.js variants pull in react-native, which esbuild can't
// parse in bare Node). In production Metro resolves the real module; this
// stub is never bundled. Returning null = "no native module", which routes
// pbkdf2.ts to the pure-TS fallback — exactly what the harness tests.
export function requireOptionalNativeModule<T>(_name: string): T | null {
  return null;
}
export function requireNativeModule<T>(_name: string): T {
  throw new Error('requireNativeModule called in test context');
}
export class NativeModule {
  static moduleName = 'stub';
}
export function registerWebModule<T>(mod: T, _name: string): T {
  return mod;
}
