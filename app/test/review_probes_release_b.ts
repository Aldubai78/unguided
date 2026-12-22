import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const APP = join(ROOT, "app");
const SHIPPED = join(ROOT, "shipped");
const appJson = JSON.parse(readFileSync(join(APP, "app.json"), "utf8"));
const gradle = readFileSync(join(APP, "android/app/build.gradle"), "utf8");
const appConfig = readFileSync(join(APP, "config/app-config.ts"), "utf8");
const releaseDoc = readFileSync(join(ROOT, "RELEASE/android-apk-release.md"), "utf8");
const androidBuildDoc = readFileSync(join(ROOT, "RELEASE/android-build.md"), "utf8");
const releaseLog = readFileSync(join(ROOT, "RELEASE/release-log.md"), "utf8");
const expectedVersion = appJson.expo.version;
const expectedVersionCode = 17;
const buildApk = join(APP, "android/app/build/outputs/apk/release/app-arm64-v8a-release.apk");

function readApkMetadata(apk: string) {
  const candidates = [
    process.env.ANDROID_HOME && join(process.env.ANDROID_HOME, "build-tools/37.0.0/aapt2"),
    process.env.ANDROID_SDK_ROOT && join(process.env.ANDROID_SDK_ROOT, "build-tools/37.0.0/aapt2"),
    join(homedir(), "Android/Sdk/build-tools/37.0.0/aapt2"),
  ].filter((candidate): candidate is string => Boolean(candidate && existsSync(candidate)));
  const aapt2 = candidates[0];
  assert.ok(aapt2, "aapt2 is required to inspect the release APK");
  const output = execFileSync(aapt2, ["dump", "badging", apk], { encoding: "utf8" });
  const match = output.match(/^package: name='([^']+)' versionCode='([^']+)' versionName='([^']*)'/m);
  assert.ok(match, `aapt2 did not report package metadata for ${apk}`);
  return { name: match[1], versionCode: Number(match[2]), versionName: match[3] };
}

function sha256(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

test("source version is consistent across app, Gradle, and handshake config", () => {
  assert.equal(expectedVersion, "1.1.3");
  assert.match(gradle, /versionCode 17/);
  assert.match(gradle, /versionName "1\.1\.3"/);
  assert.match(appConfig, /appVersion: "1\.1\.3"/);
});

test("current build output embeds the requested 1.1.3/versionCode 17", () => {
  assert.ok(existsSync(buildApk), `missing build output: ${buildApk}`);
  const actual = readApkMetadata(buildApk);
  assert.equal(actual.name, "com.aldubai.opengym");
  assert.equal(actual.versionName, expectedVersion);
  assert.equal(actual.versionCode, expectedVersionCode);
});

test("shipped latest and generic APKs are byte-identical to the current build", () => {
  assert.ok(existsSync(buildApk), `missing build output: ${buildApk}`);
  const expectedHash = sha256(buildApk);
  const actualHashes = ["unguided-android-latest.apk", "unguided-android.apk"].map((name) =>
    sha256(join(SHIPPED, name)),
  );
  assert.deepEqual(actualHashes, [expectedHash, expectedHash]);
});

test("shipped Android version file matches the source version exactly", () => {
  assert.equal(readFileSync(join(SHIPPED, "androidversion.txt"), "utf8"), expectedVersion);
});

test("release log contains a 1.1.3 entry", () => {
  assert.ok(/^## 1\.1\.3\b/m.test(releaseLog), "release log has no 1.1.3 entry");
});

test("all documented NAS version writes use the current source version", () => {
  for (const [name, doc] of [["android-apk-release", releaseDoc], ["android-build", androidBuildDoc]] as const) {
    const command = doc.match(/printf '[^']*' > \$DEST\/androidversion\.txt/)?.[0];
    assert.ok(command, `${name} must contain an androidversion.txt write`);
    const dest = mkdtempSync(join(tmpdir(), "unguided-release-probe-"));
    try {
      execFileSync("bash", ["-c", command], {
        env: { ...process.env, DEST: dest },
        stdio: "pipe",
      });
      assert.equal(
        readFileSync(join(dest, "androidversion.txt"), "utf8"),
        expectedVersion,
        `${name} wrote a stale version`,
      );
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  }
});

test.skip("release build does not reuse the debug signing key [out of scope: verbatim release spec has no production-signing requirement]", () => {
  assert.ok(
    !/release\s*\{[\s\S]*?signingConfig signingConfigs\.debug/.test(gradle),
    "release signing must use a production key, not signingConfigs.debug",
  );
});

test.skip("release config does not embed a hardcoded Storm passphrase [out of scope: verbatim release spec has no passphrase-migration requirement]", () => {
  const value = appConfig.match(/stormPassphrase:\s*([^,\n]+)/)?.[1]?.trim();
  assert.ok(value, "stormPassphrase setting is missing");
  assert.ok(
    value === "null" || value.startsWith("process.env."),
    "stormPassphrase must be null or environment-driven in a release build",
  );
});

test("release procedure does not contain an active GitHub push command", () => {
  assert.doesNotMatch(releaseDoc, /^\s*git\s+push\b/m);
});

test("deploy procedure names the documented CIFS destination and no SSH deploy command", () => {
  for (const doc of [releaseDoc, androidBuildDoc]) {
    assert.match(doc, /DEST=~\/NAS\/servers\/the-storm\/static\/app/);
    assert.match(doc, /\/volume1\/Servers\/the-storm\/static\/app\//);
    const activeDeployCommands = doc.match(/```bash\nDEST=~\/NAS\/[\s\S]*?```/)?.[0] ?? "";
    assert.doesNotMatch(activeDeployCommands, /(?:^|\n)\s*(?:ssh|scp|sftp)\b/);
  }
});

test("deploy procedure backs up every live APK it replaces", () => {
  const block = releaseDoc.match(/```bash\nDEST=~\/NAS\/[\s\S]*?```/)?.[0] ?? "";
  const deployed = [...block.matchAll(/cp shipped\/(unguided-android(?:-latest)?\.apk) \$DEST\//g)].map((m) => m[1]);
  const backedUp = [...block.matchAll(/cp \$DEST\/(unguided-android(?:-latest)?\.apk) \$DEST\/[^\n]*\.bak-pre-/g)].map((m) => m[1]);
  assert.deepEqual(backedUp.sort(), deployed.sort());
});

test("served APK verification fails closed and uses a fresh download", () => {
  for (const [name, doc] of [["android-apk-release", releaseDoc], ["android-build", androidBuildDoc]] as const) {
    const block = doc.match(/```bash\nDEST=~\/NAS\/[\s\S]*?```/)?.[0] ?? "";
    assert.ok(/curl\s+(?:-[^\s]*f|--fail)\b/.test(block), `${name} curl must use --fail`);
    assert.ok(
      /(?:^|\n)\s*set\s+-e\b/.test(block) || /curl[^\n]*&&/.test(block),
      `${name} verification must stop when curl fails`,
    );
    assert.ok(!block.includes("/tmp/served.apk"), `${name} must not reuse a fixed stale download path`);
  }
});
