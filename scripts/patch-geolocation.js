#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const locationUtilsPath = path.join(
  __dirname,
  '..',
  'node_modules',
  'react-native-geolocation-service',
  'ios',
  'LocationUtils.swift'
);

try {
  if (!fs.existsSync(locationUtilsPath)) {
    console.log('ℹ react-native-geolocation-service not found, skipping iOS location-integrity patch');
    process.exit(0);
  }

  let content = fs.readFileSync(locationUtilsPath, 'utf8');
  if (content.includes('"mocked": isSoftwareSimulated')) {
    console.log('ℹ iOS location-integrity patch already applied');
    process.exit(0);
  }

  const oldFunction = `func locationToDict(_ location: CLLocation) -> [String: Any] {
  return [
    "coords": [
      "latitude": location.coordinate.latitude,
      "longitude": location.coordinate.longitude,
      "altitude": location.altitude,
      "accuracy": location.horizontalAccuracy,
      "altitudeAccuracy": location.verticalAccuracy,
      "heading": location.course,
      "speed": location.speed
    ],
    "timestamp": location.timestamp.timeIntervalSince1970 * 1000 // ms
  ]
}`;

  const newFunction = `func locationToDict(_ location: CLLocation) -> [String: Any] {
  // iOS 15+ identifies locations injected by on-device software (including
  // Xcode simulation). Expose that signal through the existing JS API.
  var isSoftwareSimulated = false
  if #available(iOS 15.0, *) {
    isSoftwareSimulated = location.sourceInformation?.isSimulatedBySoftware ?? false
  }

  return [
    "coords": [
      "latitude": location.coordinate.latitude,
      "longitude": location.coordinate.longitude,
      "altitude": location.altitude,
      "accuracy": location.horizontalAccuracy,
      "altitudeAccuracy": location.verticalAccuracy,
      "heading": location.course,
      "speed": location.speed
    ],
    "timestamp": location.timestamp.timeIntervalSince1970 * 1000, // ms
    "mocked": isSoftwareSimulated
  ]
}`;

  if (!content.includes(oldFunction)) {
    throw new Error(
      'react-native-geolocation-service iOS source changed; location-integrity patch was not applied'
    );
  }

  content = content.replace(oldFunction, newFunction);
  fs.writeFileSync(locationUtilsPath, content, 'utf8');
  console.log('✓ Patched react-native-geolocation-service to expose iOS simulated locations');
} catch (err) {
  console.error('✗ iOS location-integrity patch failed:', err.message);
  process.exit(1);
}
