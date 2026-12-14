import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * Native PBKDF2 module accessor.
 *
 * requireOptionalNativeModule returns null in Expo Go (local modules don't
 * load there), which lets src/pbkdf2.ts route to the pure-TS fallback without
 * try/catch tricks. In native builds (TestFlight / APK) it returns the module.
 *
 * ⚠️ The name 'Pbkdf2' MUST match Name("Pbkdf2") in the Android Kotlin and
 * iOS Swift definitions. If they diverge, the app SILENTLY falls back to TS
 * in release builds — src/pbkdf2.ts reports an error in that case (non-DEV)
 * so it can't go unnoticed.
 */
export interface Pbkdf2NativeModule {
  /** Derive PBKDF2-HMAC-SHA256. All inputs/outputs are hex-encoded bytes. */
  deriveSha256(pwHex: string, saltHex: string, iters: number, dkLen: number): Promise<string>;
}

const Pbkdf2Native = requireOptionalNativeModule<Pbkdf2NativeModule>('Pbkdf2');

export default Pbkdf2Native;
