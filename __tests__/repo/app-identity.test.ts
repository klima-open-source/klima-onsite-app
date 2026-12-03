/**
 * @jest-environment node
 *
 * The app on the phone (identidad §1.6, TI.5): it is called Klima Onsite, it
 * keeps the icon people already have — the lime S on navy of 1.3.3 — and it
 * is the same app, so it updates in place and keeps what is on the phone.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { COPIED_TEXTS } from '../../src/onsite/home/texts';
import { JORNADA_COLORS } from '../../src/ui/tokens';

const root = path.resolve(__dirname, '..', '..');
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(root, ...parts), 'utf8');
const res = (...parts: string[]) =>
  path.join('android', 'app', 'src', 'main', 'res', ...parts);
const appIcon = (file: string) =>
  path.join('ios', 'Facial', 'Images.xcassets', 'AppIcon.appiconset', file);

const sha256 = (file: string) =>
  crypto
    .createHash('sha256')
    .update(fs.readFileSync(path.join(root, file)))
    .digest('hex');

/** A PNG's size, from its header. */
function pngSize(file: string): { width: number; height: number } {
  const bytes = fs.readFileSync(path.join(root, file));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The icon files of 1.3.3 (`d8f5a89`), as people have them installed. */
const ICONS_OF_1_3_3: ReadonlyArray<[string, string]> = [
  [
    res('mipmap-mdpi', 'ic_launcher.png'),
    '84fbc5fe2575a7e9e110fd11b001d3bdd367a77ff802243721824b4eda1b4a70',
  ],
  [
    res('mipmap-mdpi', 'ic_launcher_round.png'),
    '84fbc5fe2575a7e9e110fd11b001d3bdd367a77ff802243721824b4eda1b4a70',
  ],
  [
    res('mipmap-hdpi', 'ic_launcher.png'),
    '506857cd14bb87d8dd0f76c48cd0161b33813b0068f080f1b2bef014e8791ffb',
  ],
  [
    res('mipmap-hdpi', 'ic_launcher_round.png'),
    '5e1dd1104840e8714efed96385b34892be54179a5b89a373bb2f976d1102cb92',
  ],
  [
    res('mipmap-xhdpi', 'ic_launcher.png'),
    'fbc16274abf310441b2caf06a2f70e668c90ff362367b382baf8f111e6f90b69',
  ],
  [
    res('mipmap-xhdpi', 'ic_launcher_round.png'),
    'fbc16274abf310441b2caf06a2f70e668c90ff362367b382baf8f111e6f90b69',
  ],
  [
    res('mipmap-xxhdpi', 'ic_launcher.png'),
    '77c60a0e26f0a5ea3e6b8c5450e487488a3e02a3b93be3b3b64fac64a63ed653',
  ],
  [
    res('mipmap-xxhdpi', 'ic_launcher_round.png'),
    '77c60a0e26f0a5ea3e6b8c5450e487488a3e02a3b93be3b3b64fac64a63ed653',
  ],
  [
    res('mipmap-xxxhdpi', 'ic_launcher.png'),
    'f46a879cfe9f0df5af5a8556c93caeee0e632f4905cbd0e5c96723d9f5217c43',
  ],
  [
    res('mipmap-xxxhdpi', 'ic_launcher_round.png'),
    'f46a879cfe9f0df5af5a8556c93caeee0e632f4905cbd0e5c96723d9f5217c43',
  ],
  [
    appIcon('icon-40.png'),
    'd248ac5707eda62639a89dfeb44e237a6c3a1b437ec7f8b289cc153bbe63a135',
  ],
  [
    appIcon('icon-58.png'),
    '70466190f86cfdf0cd915567b4388c0034724925bd1675e14e10191899edbcda',
  ],
  [
    appIcon('icon-60.png'),
    '51aba3d2e22b0d7ff34af6e652c7b479354e2f8c55d94b1785d39fe579d7cc3a',
  ],
  [
    appIcon('icon-80.png'),
    'c7de6c647e5c78ed8af4f8bbd06f9ca17f48502258795ae426a2df733b51f6ec',
  ],
  [
    appIcon('icon-87.png'),
    '93a3ca47e518d8309868dfd78501a065b2eec73d570218499ed3dcef46e340e4',
  ],
  [
    appIcon('icon-120.png'),
    '552a795688ebbc86d1e7649438b7efbf251def85cb2592bfc089f10137c2f0d3',
  ],
  [
    appIcon('icon-152.png'),
    '5c173fa2bfb6ed46673503a98db1437b67c11fc8be26d8aa7f423b412cbc9e87',
  ],
  [
    appIcon('icon-167.png'),
    '65c93fd2135cdfbe8add32edd2f30a7998a7688dbe68ef28c4bed9a7ef6baa1a',
  ],
  [
    appIcon('icon-180.png'),
    '742b1806a93d111538bf7239ab03436238574c342cb53b36ccfbc447686b6b83',
  ],
  [
    appIcon('icon-1024.png'),
    '5ab2ce5580a81d3b4c22f35ad81243afd0b1506a335da714319357f57758926d',
  ],
  [
    appIcon('icono_app.png'),
    '15339ceaab341c0ecf9f5bd6b39c392556a01be02ded3da638c6336be45d0b52',
  ],
];

const DENSITIES: ReadonlyArray<[string, number]> = [
  ['mdpi', 1],
  ['hdpi', 1.5],
  ['xhdpi', 2],
  ['xxhdpi', 3],
  ['xxxhdpi', 4],
];

describe('the launcher keeps the Solé icon', () => {
  it.each(ICONS_OF_1_3_3)('%s is the one of 1.3.3', (file, hash) => {
    expect(sha256(file)).toBe(hash);
  });

  it('Android 8+ draws the same S as an adaptive icon on the brand navy, and Android 13+ can theme it', () => {
    for (const icon of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
      const xml = read(res('mipmap-anydpi-v26', icon));
      expect(xml).toContain(
        '<background android:drawable="@color/ic_launcher_background" />',
      );
      expect(xml).toContain(
        '<foreground android:drawable="@mipmap/ic_launcher_foreground" />',
      );
      expect(xml).toContain(
        '<monochrome android:drawable="@mipmap/ic_launcher_monochrome" />',
      );
    }
    expect(read(res('values', 'ic_launcher_background.xml'))).toContain(
      `<color name="ic_launcher_background">${JORNADA_COLORS.marca}</color>`,
    );
  });

  it.each(DENSITIES)(
    'the adaptive layers are 108 dp at %s',
    (density, scale) => {
      for (const layer of [
        'ic_launcher_foreground',
        'ic_launcher_monochrome',
      ]) {
        const size = Math.round(108 * scale);
        expect([
          layer,
          pngSize(res(`mipmap-${density}`, `${layer}.png`)),
        ]).toEqual([layer, { width: size, height: size }]);
      }
    },
  );
});

describe('the iOS launch screen', () => {
  const storyboard = read('ios', 'Facial', 'LaunchScreen.storyboard');

  it('has no template text', () => {
    expect(storyboard).not.toContain('Facial');
    expect(storyboard).not.toContain('Powered by React Native');
    expect(storyboard).not.toContain('<label');
  });

  it('is white with the Solé logo in the middle, as the attendance Login, in light and dark mode alike', () => {
    expect(storyboard).toContain(
      '<color key="backgroundColor" red="1" green="1" blue="1" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>',
    );
    expect(storyboard).not.toContain('systemBackgroundColor');
    expect(storyboard).toMatch(/<imageView [^>]*image="SoleLogo"/);
    expect(storyboard).toMatch(
      /firstAttribute="centerX" secondItem="Ze5-6b-2t3" secondAttribute="centerX"/,
    );
    expect(storyboard).toMatch(
      /firstAttribute="centerY" secondItem="Ze5-6b-2t3" secondAttribute="centerY"/,
    );
    const logo = path.join(
      'ios',
      'Facial',
      'Images.xcassets',
      'SoleLogo.imageset',
    );
    expect(JSON.parse(read(logo, 'Contents.json')).images).toContainEqual({
      filename: 'sole_logo.png',
      idiom: 'universal',
      scale: '3x',
    });
    expect(sha256(path.join(logo, 'sole_logo.png'))).toBe(
      sha256(path.join('src', 'facial', 'assets', 'sole_logo.png')),
    );
  });
});

describe('the app is called Klima Onsite on both platforms', () => {
  it('in the Android launcher, the iOS home screen and the app’s own declaration', () => {
    expect(read(res('values', 'strings.xml'))).toContain(
      `<string name="app_name">${COPIED_TEXTS.appName}</string>`,
    );
    expect(
      read('android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    ).toContain('android:label="@string/app_name"');
    expect(read('ios', 'Facial', 'Info.plist')).toContain(
      `<key>CFBundleDisplayName</key>\n\t<string>${COPIED_TEXTS.appName}</string>`,
    );
    expect(JSON.parse(read('app.json')).displayName).toBe(COPIED_TEXTS.appName);
  });

  it('the old name is left nowhere a phone shows it', () => {
    for (const file of [
      res('values', 'strings.xml'),
      path.join('ios', 'Facial', 'Info.plist'),
      'app.json',
    ]) {
      expect([file, read(file).includes('Solé Face ID')]).toEqual([
        file,
        false,
      ]);
    }
  });

  // Ignored while the project uses its own Info.plist, but a generated one would take it: never a second name.
  it('the Xcode project names it as the Info.plist does, in both configurations', () => {
    const plistName =
      /<key>CFBundleDisplayName<\/key>\s*<string>([^<]*)<\/string>/.exec(
        read('ios', 'Facial', 'Info.plist'),
      )?.[1];
    const projectNames = [
      ...read('ios', 'Facial.xcodeproj', 'project.pbxproj').matchAll(
        /INFOPLIST_KEY_CFBundleDisplayName = (?:"([^"]*)"|([^;]*));/g,
      ),
    ].map(match => match[1] ?? match[2]);
    expect(plistName).toBe(COPIED_TEXTS.appName);
    expect(projectNames).toEqual([plistName, plistName]);
  });
});

describe('it is the same app: it updates in place and keeps what is on the phone', () => {
  it('the package, the bundle id and the registered component did not change', () => {
    const gradle = read('android', 'app', 'build.gradle');
    expect(gradle).toContain('applicationId "co.solenium.facial"');
    expect(gradle).toContain('namespace "co.solenium.facial"');
    const pbxproj = read('ios', 'Facial.xcodeproj', 'project.pbxproj');
    const bundleIds = [
      ...pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g),
    ].map(match => match[1]);
    expect(bundleIds).toEqual(['co.solenium.facial', 'co.solenium.facial']);
    expect(JSON.parse(read('app.json')).name).toBe('Facial');
    expect(
      read(
        'android',
        'app',
        'src',
        'main',
        'java',
        'co',
        'solenium',
        'facial',
        'MainActivity.kt',
      ),
    ).toContain('override fun getMainComponentName(): String = "Facial"');
  });
});
