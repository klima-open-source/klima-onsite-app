#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const buildGradlePath = path.join(
  __dirname,
  '..',
  'node_modules',
  'onnxruntime-react-native',
  'android',
  'build.gradle'
);

// The buildscript block of the package (AGP 7.4.2 conflicts with Gradle 9). Its body holds
// `repositories { }` and `dependencies { }`, so the pattern accepts one level of nested braces:
// stopping at the first `}` leaves an orphan block that Gradle cannot compile.
const BUILDSCRIPT_BLOCK = /buildscript\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*\n?/s;

/** True when every `{` has its `}` and none closes before it opens; comments and quoted text are ignored. */
function bracesBalanced(source) {
  // One pass, left to right: whichever of comment or string starts first wins, so a
  // `//` inside a quoted URL is text and an apostrophe inside a comment is a comment.
  const code = source.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g,
    ''
  );
  let depth = 0;
  for (const char of code) {
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/**
 * The patched build.gradle of onnxruntime-react-native, as a pure function.
 * Idempotent: patching an already patched file returns it unchanged.
 * Throws when the result is not a file Gradle can read, or the package changed shape.
 */
function patchOnnxBuildGradle(original) {
  let content = original;

  // Remove buildscript block (uses AGP 7.4.2 which conflicts with Gradle 9)
  content = content.replace(BUILDSCRIPT_BLOCK, '');

  // Patch VersionNumber usage (removed in Gradle 9)
  const oldCheck = 'if (VersionNumber.parse(REACT_NATIVE_VERSION) < VersionNumber.parse("0.71")) {';
  const newCheck = 'if (false) { // VersionNumber removed in Gradle 9';
  content = content.replace(oldCheck, newCheck);

  // Align libonnxruntimejsi.so to 16 KB pages, required by Play for targetSdk 35+.
  // React Native's Gradle plugin injects this flag into the modules it configures,
  // but this package declares its own externalNativeBuild and NDK 27 defaults to
  // 4 KB, so the flag has to be added by hand. NDK 28 would make it the default.
  const oldArgs = 'arguments "-DANDROID_STL=c++_shared",';
  const newArgs =
    'arguments "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON",\n' +
    '            "-DANDROID_STL=c++_shared",';
  if (!content.includes('ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES')) {
    if (!content.includes(oldArgs)) {
      throw new Error(
        'onnxruntime-react-native build.gradle changed; 16 KB page-size patch was not applied'
      );
    }
    content = content.replace(oldArgs, newArgs);
  }

  if (/\bbuildscript\b/.test(content) || !bracesBalanced(content)) {
    throw new Error(
      'onnxruntime-react-native build.gradle is left with a broken block after patching ' +
        '(buildscript removal); Gradle would fail to compile it. Reinstall the package and review the patch.'
    );
  }
  return content;
}

function main() {
  try {
    if (!fs.existsSync(buildGradlePath)) {
      console.log('ℹ onnxruntime-react-native not found, skipping patch');
      return;
    }
    const originalContent = fs.readFileSync(buildGradlePath, 'utf8');
    const content = patchOnnxBuildGradle(originalContent);
    if (content !== originalContent) {
      fs.writeFileSync(buildGradlePath, content, 'utf8');
      console.log('✓ Patched onnxruntime-react-native for Gradle 9');
    } else {
      console.log('ℹ onnxruntime-react-native already patched');
    }
  } catch (err) {
    console.error('✗ Patch failed:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { patchOnnxBuildGradle, bracesBalanced };
