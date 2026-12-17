// Registers test/ts-hooks.mjs as a module customization hook.
// Usage: node --import ./test/register-hooks.mjs --test test/*.test.ts
//        node --import ./test/register-hooks.mjs src/__tests__/pbkdf2-verify.ts
import { register } from "node:module";

register("./ts-hooks.mjs", import.meta.url);
