import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const appJsonUrl = new URL("../app.json", import.meta.url);
const gradleUrl = new URL("../android/app/build.gradle", import.meta.url);
const configUrl = new URL("../config/app-config.ts", import.meta.url);
const shippedDir = fileURLToPath(new URL("../../shipped/", import.meta.url));
const releaseDocUrl = new URL("../../RELEASE/android-apk-release.md", import.meta.url);
const releaseLogUrl = new URL("../../RELEASE/release-log.md", import.meta.url);

const appJson = JSON.parse(readFileSync(appJsonUrl, "utf8"));
const gradle = readFileSync(gradleUrl, "utf8");
const config = readFileSync(configUrl, "utf8");
const requestedVersion = appJson.expo.version;
const requestedCode = Number(gradle.match(/\bversionCode\s+(\d+)/)?.[1]);

function aapt2Path(): string {
  if (process.env.AAPT2 && existsSync(process.env.AAPT2)) return process.env.AAPT2;
  const buildTools = join(homedir(), "Android", "Sdk", "build-tools");
  if (!existsSync(buildTools)) throw new Error("Android build-tools with aapt2 is required");
  const candidates = readdirSync(buildTools, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const candidate of candidates) {
    const path = join(buildTools, candidate, "aapt2");
    if (existsSync(path)) return path;
  }
  throw new Error("Android build-tools with aapt2 is required");
}

function badging(apkPath: string): string {
  return execFileSync(aapt2Path(), ["dump", "badging", apkPath], { encoding: "utf8" });
}

function packageLine(apkPath: string): string {
  const line = badging(apkPath).split("\n").find((line) => line.startsWith("package:"));
  assert.ok(line, `aapt2 returned no package line for ${apkPath}`);
  return line;
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

test("source versionName, versionCode, and in-app version agree", () => {
  const versionName = gradle.match(/\bversionName\s+"([^"]+)"/)?.[1];
  const appVersion = config.match(/\bappVersion:\s*"([^"]+)"/)?.[1];
  assert.equal(versionName, requestedVersion);
  assert.equal(appVersion, requestedVersion);
  assert.equal(requestedVersion, "1.1.3");
  assert.equal(requestedCode, 17);
});

test("staged androidversion.txt matches the requested source version", () => {
  const staged = readFileSync(join(shippedDir, "androidversion.txt"), "utf8");
  assert.equal(staged, requestedVersion);
});

test("release guide deploy command writes the requested version", () => {
  const doc = readFileSync(releaseDocUrl, "utf8");
  const match = doc.match(/printf\s+['"]([^'"]+)['"]\s*>\s*\$DEST\/androidversion\.txt/);
  assert.ok(match, "release guide has no androidversion.txt deploy command to check");
  assert.equal(match[1], requestedVersion);
});

test("release log contains an entry for the requested version", () => {
  const log = readFileSync(releaseLogUrl, "utf8");
  assert.match(log, new RegExp(`^##\\s+${requestedVersion.replaceAll(".", "\\.")}\\s+—`, "m"));
});

test("latest and generic staged APK copies are byte-identical", () => {
  const latest = join(shippedDir, "unguided-android-latest.apk");
  const generic = join(shippedDir, "unguided-android.apk");
  assert.equal(sha256(latest), sha256(generic));
});

test("staged latest and generic APKs embed the requested version and code", () => {
  for (const name of ["unguided-android-latest.apk", "unguided-android.apk"]) {
    const line = packageLine(join(shippedDir, name));
    assert.match(line, new RegExp(`versionCode='${requestedCode}'`), name);
    assert.match(line, new RegExp(`versionName='${requestedVersion.replaceAll(".", "\\.")}'`), name);
  }
});

test("a dated staged APK embeds the requested version and code", () => {
  const dated = readdirSync(shippedDir)
    .filter((name) => /^unguided-android-\d{8}-.*\.apk$/.test(name))
    .map((name) => join(shippedDir, name));
  assert.ok(dated.length > 0, "no dated staged APK found");
  const matching = dated.filter((path) => {
    const line = packageLine(path);
    return line.includes(`versionCode='${requestedCode}'`) && line.includes(`versionName='${requestedVersion}'`);
  });
  assert.ok(matching.length > 0, `no dated APK embeds ${requestedVersion}/${requestedCode}`);
});
