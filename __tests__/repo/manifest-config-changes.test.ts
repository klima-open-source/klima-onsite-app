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
    'density',
  ])('%s', change => {
    expect(declared).toContain(change);
  });
});
