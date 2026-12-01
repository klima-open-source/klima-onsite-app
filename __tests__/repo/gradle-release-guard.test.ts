/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const gradle = fs.readFileSync(
  path.resolve(__dirname, '..', '..', 'android', 'app', 'build.gradle'),
  'utf8',
);

/** The pattern the release-key guard matches task names with, read from the file Gradle runs. */
function guardPattern(): RegExp {
  const match = /it\.name ==~ \/(.+)\/\n/.exec(gradle);
  if (!match)
    throw new Error('The release guard no longer matches task names.');
  return new RegExp(match[1]);
}

describe('the release-key guard in android/app/build.gradle', () => {
  it.each([
    'assembleRelease',
    'bundleRelease',
    'packageRelease',
    'installRelease',
  ])('%s needs the release key', task => {
    expect(guardPattern().test(task)).toBe(true);
  });

  it.each([
    'assembleDebug',
    'bundleDebug',
    'test',
    'check',
    'testReleaseUnitTest',
    'lintRelease',
    'lintVitalRelease',
    'lintVitalAnalyzeRelease',
    'createBundleReleaseJsAndAssets',
    'compileReleaseKotlin',
    'assembleReleaseUnitTest',
  ])('%s does not', task => {
    expect(guardPattern().test(task)).toBe(false);
  });
});
