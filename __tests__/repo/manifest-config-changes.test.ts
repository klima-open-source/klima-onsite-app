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
});

describe('what the captures of a report need from the phone', () => {
  const plist = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'ios', 'Facial', 'Info.plist'),
    'utf8',
  );
  const permission = (name: string) =>
    new RegExp(`<uses-permission android:name="android.permission.${name}"\\s*/>`);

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
    expect(manifest).toContain('xmlns:tools="http://schemas.android.com/tools"');
  });

  it('nothing records in the background: no microphone service on Android, no audio background mode on iOS', () => {
    expect(manifest).not.toMatch(/FOREGROUND_SERVICE_MICROPHONE|foregroundServiceType="microphone"/);
    expect(plist).not.toMatch(/<string>audio<\/string>/);
  });

  it('iOS says why it wants the microphone, in Spanish (spec §8.5)', () => {
    expect(plist).toContain(
      '<key>NSMicrophoneUsageDescription</key>\n\t<string>Klima Onsite usa el micrófono para grabar los audios de tus reportes de obra.</string>',
    );
  });
});

describe('what the farm-entry record needs from the phone', () => {
  const plistText = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'ios', 'Facial', 'Info.plist'),
    'utf8',
  );
  const permissions = [
    ...manifest.matchAll(/<uses-permission android:name="android\.permission\.([A-Z_]+)"\s*\/>/g),
  ].map(match => match[1]);

  it('declares only what the record uses: location (already for attendance), all the time, boot, and the wake lock of its task', () => {
    for (const used of [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'RECEIVE_BOOT_COMPLETED',
      'WAKE_LOCK',
    ]) {
      expect(permissions).toContain(used);
    }
    // No continuous location in the background: no location service in the foreground.
    expect(manifest).not.toMatch(/FOREGROUND_SERVICE_LOCATION|foregroundServiceType="location"/);
    expect(manifest).not.toContain('FOREGROUND_SERVICE');
  });

  it('its receivers and task: the transitions’ receiver and the task are private; only the boot receiver listens to the system', () => {
    const block = (name: string) =>
      new RegExp(`<(receiver|service)\\s+android:name="\\.${name}"\\s+android:exported="(true|false)"`).exec(manifest);
    expect(block('KlimaGeofenceReceiver')?.[2]).toBe('false');
    expect(block('KlimaPresenceTaskService')?.[2]).toBe('false');
    expect(block('KlimaGeofenceBootReceiver')?.[2]).toBe('true');
    expect(manifest).toContain('android.intent.action.BOOT_COMPLETED');
    expect(manifest).toContain('android.intent.action.MY_PACKAGE_REPLACED');
  });

  it('iOS needs no background mode for it: region monitoring wakes the app without one', () => {
    expect(plistText).not.toMatch(/<string>location<\/string>/);
  });
});
