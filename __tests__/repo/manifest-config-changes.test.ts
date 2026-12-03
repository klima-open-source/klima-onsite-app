/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const manifest = fs.readFileSync(
  path.resolve(
    __dirname,
    '..',
    '..',
    'android',
    'app',
    'src',
    'main',
    'AndroidManifest.xml',
  ),
  'utf8',
);

describe('MainActivity handles its own configuration changes', () => {
  const declared = (/android:configChanges="([^"]+)"/.exec(manifest)?.[1] ?? '')
    .split('|')
    .filter(Boolean);

  // A recreated activity resets the navigation to Inicio and drops what was typed.
  it.each([
    'keyboard',
    'keyboardHidden',
    'orientation',
    'screenLayout',
    'screenSize',
    'smallestScreenSize',
    'uiMode',
    'fontScale',
  ])('%s', change => {
    expect(declared).toContain(change);
  });

  // RN's template recreates the activity on a density change: pixel-converted props must not go stale.
  it('density is left to recreate the activity', () => {
    expect(declared).not.toContain('density');
  });
});

describe('the launch window', () => {
  const styles = fs.readFileSync(
    path.resolve(
      __dirname,
      '..',
      '..',
      'android',
      'app',
      'src',
      'main',
      'res',
      'values',
      'styles.xml',
    ),
    'utf8',
  );

  it('is white before any JS runs, with no night override to undo it', () => {
    expect(styles).toContain(
      '<item name="android:windowBackground">@android:color/white</item>',
    );
    const resDir = path.resolve(
      __dirname,
      '..',
      '..',
      'android',
      'app',
      'src',
      'main',
      'res',
    );
    expect(
      fs.readdirSync(resDir).filter(d => d.startsWith('values-night')),
    ).toEqual([]);
  });

  // While the bundle loads and the first screen is decided, no grey strip: the bar is the window's white.
  it('has a white bar with dark icons over it, never the theme’s grey', () => {
    expect(styles).toContain(
      '<item name="android:statusBarColor">@android:color/white</item>',
    );
    expect(styles).toContain(
      '<item name="android:windowLightStatusBar">true</item>',
    );
  });
});

describe('what the captures of a report need from the phone', () => {
  const plist = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'ios', 'Facial', 'Info.plist'),
    'utf8',
  );
  const permission = (name: string) =>
    new RegExp(
      `<uses-permission android:name="android.permission.${name}"\\s*/>`,
    );

  it('Android asks for the microphone and can buzz; the library’s shared-storage permissions are taken out', () => {
    expect(manifest).toMatch(permission('RECORD_AUDIO'));
    expect(manifest).toMatch(permission('VIBRATE'));
    for (const storage of ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) {
      expect(manifest).toMatch(
        new RegExp(
          `<uses-permission android:name="android.permission.${storage}" tools:node="remove"\\s*/>`,
        ),
      );
    }
    expect(manifest).toContain(
      'xmlns:tools="http://schemas.android.com/tools"',
    );
  });

  it('nothing records in the background: no microphone service on Android, no audio background mode on iOS', () => {
    expect(manifest).not.toMatch(
      /FOREGROUND_SERVICE_MICROPHONE|foregroundServiceType="microphone"/,
    );
    expect(plist).not.toMatch(/<string>audio<\/string>/);
  });

  it('iOS says why it wants the microphone, in Spanish (spec §8.5)', () => {
    expect(plist).toContain(
      '<key>NSMicrophoneUsageDescription</key>\n\t<string>Klima Onsite usa el micrófono para grabar los audios de tus reportes de obra.</string>',
    );
  });
});

describe('what the farm-entry record needs from the phone', () => {
  const root = path.resolve(__dirname, '..', '..');
  const read = (...parts: string[]) =>
    fs.readFileSync(path.join(root, ...parts), 'utf8');
  const plistText = read('ios', 'Facial', 'Info.plist');
  const background = read(
    'android',
    'app',
    'src',
    'presenceBackground',
    'AndroidManifest.xml',
  );
  const gradle = read('android', 'app', 'build.gradle');
  const rules = read(
    'android',
    'app',
    'src',
    'main',
    'res',
    'xml',
    'data_extraction_rules.xml',
  );
  const permissionsOf = (xml: string) =>
    [
      ...xml.matchAll(
        /<uses-permission android:name="android\.permission\.([A-Z_]+)"\s*\/>/g,
      ),
    ].map(match => match[1]);

  it('the shared manifest has nothing of the record with the app closed: a Play upload needs no background declaration', () => {
    expect(permissionsOf(manifest)).not.toContain('ACCESS_BACKGROUND_LOCATION');
    expect(permissionsOf(manifest)).not.toContain('RECEIVE_BOOT_COMPLETED');
    expect(manifest).not.toContain('KlimaGeofence');
    expect(manifest).not.toContain('KlimaPresence');
  });

  it('the background half declares only what it uses: all the time and boot; no wake lock of its own, no foreground service', () => {
    expect(permissionsOf(background)).toEqual([
      'ACCESS_BACKGROUND_LOCATION',
      'RECEIVE_BOOT_COMPLETED',
    ]);
    expect(background).not.toMatch(
      /WAKE_LOCK|FOREGROUND_SERVICE|foregroundServiceType/,
    );
  });

  it('its components: a private receiver, a job only JobScheduler binds, and a boot receiver shipped disabled', () => {
    const block = (name: string) =>
      new RegExp(
        `<(receiver|service)\\s+android:name="co\\.solenium\\.facial\\.${name}"([^>]*)>`,
      ).exec(background)?.[2] ?? '';
    expect(block('KlimaGeofenceReceiver')).toContain(
      'android:exported="false"',
    );
    expect(block('KlimaPresenceJobService')).toContain(
      'android:exported="false"',
    );
    expect(block('KlimaPresenceJobService')).toContain(
      'android:permission="android.permission.BIND_JOB_SERVICE"',
    );
    expect(block('KlimaGeofenceBootReceiver')).toContain(
      'android:enabled="false"',
    );
    expect(background).toContain('android.intent.action.BOOT_COMPLETED');
    expect(background).toContain('android.intent.action.MY_PACKAGE_REPLACED');
    expect(background).not.toContain('KlimaPresenceTaskService');
  });

  it('a Gradle property turns it on: by default debug yes, release no', () => {
    expect(gradle).toContain('findProperty("klimaPresenceBackground")');
    expect(gradle).toContain(
      'asked != null ? asked.toString().toBoolean() : buildType == "debug"',
    );
    expect(gradle).toContain(
      'getByName(buildType).manifest.srcFile "src/presenceBackground/AndroidManifest.xml"',
    );
    expect(gradle).toMatch(
      /buildConfigField "boolean", "KLIMA_PRESENCE_BACKGROUND"/,
    );
  });

  it('Klima’s data never moves to another phone, whatever Android 12+ transfers', () => {
    expect(manifest).toContain(
      'android:dataExtractionRules="@xml/data_extraction_rules"',
    );
    for (const kept of [
      'onsite.db',
      'onsite.db-wal',
      'onsite.db-shm',
      'klima_geofences.xml',
      'klima_geofence_watch.xml',
    ]) {
      expect([
        kept,
        rules.split('<device-transfer>')[1]?.includes(`path="${kept}"`),
      ]).toEqual([kept, true]);
    }
  });

  it('iOS needs no background mode for it', () => {
    expect(plistText).not.toMatch(/<string>location<\/string>/);
  });
});
