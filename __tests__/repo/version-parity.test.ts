/**
 * @jest-environment node
 *
 * One version everywhere (spec §10, plan T1.11): what the app says it is
 * (`package.json`, read by `NATIVE_APP_VERSION`), what Play shows and what the
 * App Store shows. The build numbers only go up, or the stores refuse the
 * upload and the phones refuse the update.
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(root, ...parts), 'utf8');

const gradle = read('android', 'app', 'build.gradle');
const pbxproj = read('ios', 'Facial.xcodeproj', 'project.pbxproj');
const all = (pattern: RegExp, text: string) =>
  [...text.matchAll(pattern)].map(match => match[1]);

/** The floors: the last build given to anyone (1.4.0). Raise them with every delivery. */
const ANDROID_VERSION_CODE_FLOOR = 47;
const IOS_BUILD_FLOOR = 50;

it('package.json, Android and iOS carry the same version', () => {
  const version = JSON.parse(read('package.json')).version;
  const lock = JSON.parse(read('package-lock.json'));
  expect(version).toBe('1.4.0');
  expect(lock.version).toBe(version);
  expect(lock.packages[''].version).toBe(version);
  expect(all(/versionName "([^"]+)"/g, gradle)).toEqual([version]);
  expect(all(/MARKETING_VERSION = ([^;]+);/g, pbxproj)).toEqual([
    version,
    version,
  ]);
});

it('build numbers never go back', () => {
  const codes = all(/versionCode (\d+)/g, gradle).map(Number);
  expect(codes).toHaveLength(1);
  expect(codes[0]).toBeGreaterThanOrEqual(ANDROID_VERSION_CODE_FLOOR);
  const builds = all(/CURRENT_PROJECT_VERSION = (\d+);/g, pbxproj).map(Number);
  expect(builds).toHaveLength(2);
  expect(new Set(builds).size).toBe(1);
  expect(builds[0]).toBeGreaterThanOrEqual(IOS_BUILD_FLOOR);
});
