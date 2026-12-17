// Node module-resolver hook — makes bare `node --test` work with this repo's
// TypeScript sources WITHOUT touching app code. Test-infra only.
// Added 2026-12-17 (test-net cleanup mission, phase 3; Allen option C: zero deps).
//
// Handles:
//   1. extensionless relative imports   -> retry with .ts / /index.ts
//      (app src uses extensionless imports, e.g. src/pacman/engine.ts -> ./maze)
//   2. ".js" relative imports           -> retry with .ts (ESM-in-TS convention)
//   3. bare "expo-modules-core"         -> map to the test stub
//      (RN native module is unavailable under bare node; the stub's
//      requireOptionalNativeModule returns null = the pure-TS fallback path)
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const STUB = fileURLToPath(
  new URL("../src/__tests__/stubs/expo-modules-core.ts", import.meta.url),
);

const RETRY_CODES = new Set([
  "ERR_MODULE_NOT_FOUND",
  "ERR_UNSUPPORTED_DIR_IMPORT",
  "ERR_UNKNOWN_FILE_EXTENSION",
  "ERR_UNSUPPORTED_ESM_URL_SCHEME",
]);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "expo-modules-core") {
    return { url: pathToFileURL(STUB).href, shortCircuit: true };
  }
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    const relative = specifier.startsWith(".");
    if (relative && RETRY_CODES.has(err && err.code)) {
      const base = context.parentURL
        ? path.dirname(fileURLToPath(context.parentURL))
        : process.cwd();
      const target = path.resolve(base, specifier);
      const cands = [];
      if (specifier.endsWith(".js")) cands.push(target.slice(0, -3) + ".ts");
      cands.push(target + ".ts", path.join(target, "index.ts"));
      for (const c of cands) {
        if (existsSync(c)) {
          return { url: pathToFileURL(c).href, shortCircuit: true };
        }
      }
    }
    throw err;
  }
}
