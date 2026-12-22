import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Android release version is consistent at 1.1.3 (versionCode 17)", () => {
  const appJson = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
  const gradle = readFileSync(new URL("../android/app/build.gradle", import.meta.url), "utf8");
  const config = readFileSync(new URL("../config/app-config.ts", import.meta.url), "utf8");

  assert.equal(appJson.expo.version, "1.1.3");
  assert.match(gradle, /versionCode 17/);
  assert.match(gradle, /versionName "1\.1\.3"/);
  assert.match(config, /appVersion: "1\.1\.3"/);
});
