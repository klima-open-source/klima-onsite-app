/**
 * @jest-environment node
 *
 * One guard for the owner's rule on words (`test-support/forbidden-words.ts`):
 * every word a person may read in the app — every string and JSX text of
 * `src/` (texts modules and screens alike) but the frozen attendance module,
 * the shared modules of the phone (`tsconfig.shared.json`), the iOS
 * permission texts and the Android string resources and labels — found on
 * disk, never listed by hand. A legitimate sense of a banned word is allowed
 * by its exact string only, each one with why.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  appSourceFiles,
  FORBIDDEN,
  NOT_SHOWN_BY_THE_PHONE,
  sharedModuleFiles,
  visibleStrings,
} from '../../test-support/forbidden-words';

const root = path.resolve(__dirname, '..', '..');

/** Each exact string a banned word may appear in, and why it is not what the rule forbids. */
const ALLOWED: ReadonlyMap<string, string> = new Map([
  // «revisión»: the report's review (Claude reading the report), never a review of a person.
  ['La revisión tardó demasiado.', 'outbox: the report review timed out'],
  [
    'La respuesta de la revisión no es válida.',
    'outbox: the report review answered badly',
  ],
  [
    'Revisando el audio…',
    'report screen: the report review is reading the audio',
  ],
  [
    'revisado',
    'ReviewStatus value of the report review, stored, never shown as is',
  ],
  [
    'Casa · enviado, con lo que oyó la revisión',
    'dev gallery title: the report review',
  ],
  [
    'Casa de SST · enviado, con lo que oyó la revisión',
    'dev gallery title: the report review',
  ],
  [
    'Casa del almacenista · enviado, con lo que oyó la revisión',
    'dev gallery title: the report review',
  ],
  // «revisar»: check something of one's own (the signal, the form), not being looked at.
  [
    'Sin conexión. Revisa la señal e intenta de nuevo.',
    'check the phone signal',
  ],
  ['Hay datos que revisar.', 'check the form'],
  ['Revisar de nuevo', 'asks again for her own project: the person checks her own assignment, nobody is looked at'],
  [
    'No se pudo enviar el aviso. Revisa tu conexión e inténtalo de nuevo.',
    'check the connection',
  ],
  // «riesgos»: the SST's third point, the hazards seen on the works (identidad §3.9.1).
  ['riesgos', 'SafetyPoint value: the hazards seen'],
  ['Riesgos', 'SST checklist title'],
  ['Riesgos que viste', 'SST checklist help'],
  ['Te faltó contar qué riesgos viste.', 'SST checklist missing line'],
]);

describe('the words a person may read (the owner’s rule)', () => {
  const found = visibleStrings(root);

  it('never name the night, alerts, thefts, monitoring, tracking or what gets looked at', () => {
    const offenders = found
      .filter(({ text }) => FORBIDDEN.test(text) && !ALLOWED.has(text))
      .map(({ origin, text }) => `${origin}: «${text}»`);
    expect(offenders).toEqual([]);
  });

  it('every allowed string is still there: the list holds no exception nobody needs', () => {
    const texts = new Set(found.map(({ text }) => text));
    expect([...ALLOWED.keys()].filter(text => !texts.has(text))).toEqual([]);
  });

  it('reads every kind of place, from disk', () => {
    const origins = found.map(({ origin }) => origin);
    expect(
      origins.some(origin => origin.startsWith('src/onsite/home/texts.ts')),
    ).toBe(true);
    expect(
      origins.some(origin =>
        origin.startsWith('src/onsite/outbox/native-gateway.ts'),
      ),
    ).toBe(true);
    expect(
      origins.some(origin =>
        origin.startsWith('web/app/features/reports/checklist.ts'),
      ),
    ).toBe(true);
    expect(
      origins.some(origin => origin.endsWith('NSCameraUsageDescription')),
    ).toBe(true);
    expect(
      origins.some(origin => origin.endsWith('NSMicrophoneUsageDescription')),
    ).toBe(true);
    expect(
      origins.some(origin =>
        origin.endsWith('NSLocationWhenInUseUsageDescription'),
      ),
    ).toBe(true);
    expect(
      origins.some(origin => origin.endsWith('strings.xml app_name')),
    ).toBe(true);
    // Never the frozen attendance module.
    expect(origins.some(origin => origin.startsWith('src/facial'))).toBe(false);
  });

  it('every texts module on disk is read', () => {
    const scanned = new Set(appSourceFiles(root));
    const textsModules = appSourceFiles(root).filter(file =>
      /(^|[\\/])[\w-]*texts\.tsx?$/.test(file),
    );
    expect(textsModules.length).toBeGreaterThanOrEqual(10);
    expect(textsModules.filter(file => !scanned.has(file))).toEqual([]);
    expect(sharedModuleFiles(root).length).toBeGreaterThanOrEqual(50);
  });

  it('a new texts module, a new screen and a new system string are read the day they appear', () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'forbidden-words-'));
    const write = (file: string, content: string) => {
      fs.mkdirSync(path.dirname(path.join(fixture, file)), { recursive: true });
      fs.writeFileSync(path.join(fixture, file), content);
    };
    write(
      'tsconfig.shared.json',
      '{ "files": ["web/app/features/visitors/labels.ts"] }',
    );
    write(
      'src/onsite/visitors/texts.ts',
      "export const T = { title: 'Vigilancia de ingreso' } as const;\n",
    );
    write(
      'src/onsite/visitors/Arrival.tsx',
      'export const A = () => <Text accessibilityLabel="Ingreso sospechoso">De noche</Text>;\n',
    );
    write(
      'web/app/features/visitors/labels.ts',
      'export const L = `Alerta de ${1} robo`\n',
    );
    write(
      'ios/App/Info.plist',
      '<dict><key>NSContactsUsageDescription</key><string>Para el monitoreo</string></dict>',
    );
    write(
      'android/app/src/main/res/values/strings.xml',
      '<resources><string name="aviso">Rastreo activo</string></resources>',
    );
    write(
      'android/app/src/main/AndroidManifest.xml',
      '<activity android:label="Hurto" /><activity android:label="@string/app_name" />',
    );
    write('src/facial/texts.ts', "export const F = 'noche';\n");
    try {
      const flagged = visibleStrings(fixture)
        .filter(({ text }) => FORBIDDEN.test(text))
        .map(({ origin, text }) => `${origin}: ${text}`);
      expect(flagged).toEqual(
        expect.arrayContaining([
          'src/onsite/visitors/texts.ts: Vigilancia de ingreso',
          'src/onsite/visitors/Arrival.tsx: Ingreso sospechoso',
          'src/onsite/visitors/Arrival.tsx: De noche',
          'web/app/features/visitors/labels.ts: Alerta de ',
          'web/app/features/visitors/labels.ts:  robo',
          'ios/App/Info.plist NSContactsUsageDescription: Para el monitoreo',
          'android/app/src/main/res/values/strings.xml aviso: Rastreo activo',
          'android/app/src/main/AndroidManifest.xml android:label: Hurto',
        ]),
      );
      expect(flagged).toHaveLength(8);
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('a shared module left out because the phone does not show it stays out only while the phone imports nothing else of it', () => {
    const imported = appSourceFiles(root).flatMap(file =>
      Object.entries(NOT_SHOWN_BY_THE_PHONE).flatMap(([module, allowed]) => {
        const specifier = `~/${module
          .replace(/^web\/app\//, '')
          .replace(/\.ts$/, '')}`;
        return [
          ...fs
            .readFileSync(file, 'utf8')
            .matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g),
        ]
          .filter(match => match[3] === specifier)
          .flatMap(match =>
            match[2]
              .split(',')
              .map(name => name.trim().replace(/^type\s+/, ''))
              .filter(name => name !== '' && !allowed.includes(name))
              .map(name => `${path.relative(root, file)}: ${name}`),
          );
      }),
    );
    expect(imported).toEqual([]);
  });

  it('the rule catches what it should, and not what only contains it', () => {
    for (const bad of [
      'Te avisamos de noche',
      'Una alerta al canal',
      'Para evitar robos',
      'Monitoreo de ubicación',
      'Rastreo del teléfono',
      'Seguimiento de tu ruta',
      'Lo revisa auditoría',
      'Ingreso sospechoso',
      'Un robo en la granja',
      'Se robó un panel',
      'Robé',
      'Vigilancia de ingreso',
      'La medianoche',
    ]) {
      expect([bad, FORBIDDEN.test(bad)]).toEqual([bad, true]);
    }
    for (const good of ['comprobar que marcas', 'aprobado', 'probar']) {
      expect([good, FORBIDDEN.test(good)]).toEqual([good, false]);
    }
  });
});
