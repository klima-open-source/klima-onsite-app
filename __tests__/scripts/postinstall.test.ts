/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const {
  patchOnnxBuildGradle,
  bracesBalanced,
} = require('../../scripts/postinstall');

const ONNX_BUILD_GRADLE = path.resolve(
  __dirname,
  '../../node_modules/onnxruntime-react-native/android/build.gradle',
);

const NESTED = `import java.nio.file.Paths

buildscript {
  repositories {
    google()
    mavenCentral()
  }

  dependencies {
    classpath 'com.android.tools.build:gradle:7.4.2'
    // noinspection DifferentKotlinGradleVersion
  }
}

apply plugin: 'com.android.library'

def check() {
  if (VersionNumber.parse(REACT_NATIVE_VERSION) < VersionNumber.parse("0.71")) {
    return 1
  }
}

android {
  externalNativeBuild {
    cmake {
      arguments "-DANDROID_STL=c++_shared",
                "-DFOO=1"
    }
  }
}
`;

describe('postinstall: onnxruntime build.gradle patch', () => {
  it('removes a buildscript block that holds nested blocks, leaving nothing behind', () => {
    const patched: string = patchOnnxBuildGradle(NESTED);
    expect(patched).not.toMatch(/buildscript/);
    expect(patched).not.toMatch(/classpath/);
    expect(bracesBalanced(patched)).toBe(true);
    expect(patched).toContain("apply plugin: 'com.android.library'");
    expect(patched).toContain('if (false) {');
    expect(patched).toContain('-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON');
  });

  it('is idempotent: patching a patched file changes nothing', () => {
    const once: string = patchOnnxBuildGradle(NESTED);
    expect(patchOnnxBuildGradle(once)).toBe(once);
  });

  it('patches the real file of the installed package, when it is there and unpatched', () => {
    if (!fs.existsSync(ONNX_BUILD_GRADLE)) return;
    const real = fs.readFileSync(ONNX_BUILD_GRADLE, 'utf8');
    if (!/buildscript/.test(real)) {
      // Already patched by a previous install: patching again is a no-op.
      expect(patchOnnxBuildGradle(real)).toBe(real);
      return;
    }
    const patched: string = patchOnnxBuildGradle(real);
    expect(patched).not.toMatch(/buildscript/);
    expect(bracesBalanced(patched)).toBe(true);
    expect(patchOnnxBuildGradle(patched)).toBe(patched);
  });

  it('fails loudly when an orphan block is left behind', () => {
    const orphan = `dependencies {\n  classpath 'x'\n  }\n}\n\napply plugin: 'com.android.library'\narguments "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON",\n`;
    expect(() => patchOnnxBuildGradle(orphan)).toThrow(/broken block/);
  });

  it('fails loudly when the package no longer has the line the 16 KB patch needs', () => {
    expect(() => patchOnnxBuildGradle("apply plugin: 'x'\n")).toThrow(
      /16 KB page-size patch/,
    );
  });

  it('the balance check ignores braces in comments and quotes', () => {
    expect(bracesBalanced("def a = '{' // }\n/* { */ x {\n}")).toBe(true);
    expect(bracesBalanced('x { {')).toBe(false);
    expect(bracesBalanced('} {')).toBe(false);
  });

  it('a quoted URL with // is text, not the start of a comment', () => {
    const repositories = [
      'repositories {',
      '  maven { url "https://repo.example.com/maven" }',
      "  maven { url 'https://other.example.com' }",
      '}',
    ].join('\n');
    expect(bracesBalanced(repositories)).toBe(true);
    expect(bracesBalanced('x {\n  maven { url "https://a.b/c"\n}')).toBe(false);
  });

  it('an apostrophe inside a comment does not open a string', () => {
    expect(bracesBalanced("x { // it's Bob's {\n}")).toBe(true);
  });
});
