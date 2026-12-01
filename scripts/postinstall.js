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

try {
  if (!fs.existsSync(buildGradlePath)) {
    console.log('ℹ onnxruntime-react-native not found, skipping patch');
    process.exit(0);
  }

  let content = fs.readFileSync(buildGradlePath, 'utf8');
  const originalContent = content;

  // Remove buildscript block (uses AGP 7.4.2 which conflicts with Gradle 9)
  content = content.replace(/buildscript\s*\{[^}]*\}\s*\n?/s, '');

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
