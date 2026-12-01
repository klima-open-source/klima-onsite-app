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
