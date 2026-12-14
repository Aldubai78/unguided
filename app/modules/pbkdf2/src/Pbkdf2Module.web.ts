// Web stub for the pbkdf2 native module.
//
// The app has NO web target (Expo Go / Android / iOS only), so this module is
// never actually loaded on web — it exists only so the module graph resolves
// and tsc stays clean. The app routes to pure-TS (src/pbkdf2.ts) whenever the
// native module is absent (requireOptionalNativeModule returns null).
import { registerWebModule } from 'expo';

class Pbkdf2WebModule {
  async deriveSha256(): Promise<string> {
    throw new Error('pbkdf2 native module is not available on web');
  }
}

export default registerWebModule(Pbkdf2WebModule, 'Pbkdf2');
