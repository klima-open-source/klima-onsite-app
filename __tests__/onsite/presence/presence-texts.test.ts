/**
 * @jest-environment node
 *
 * The owner's rule for every text a person may read about the farm-entry
 * record — the screen, the system's permission texts, notifications: say what
 * is recorded and why in general terms; never the night, alerts, thefts,
 * monitoring or tracking, nor what makes anything be looked at.
 */
import fs from 'fs';
import path from 'path';
import {
  PRESENCE_CHOICE_TEXTS,
  PRESENCE_INTRO_TEXTS,
} from '../../../src/onsite/presence/texts';

const root = path.resolve(__dirname, '..', '..', '..');
const plist = fs.readFileSync(
  path.join(root, 'ios', 'Facial', 'Info.plist'),
  'utf8',
);

/** Words start and end where no Spanish letter is (JS `\b` stops at «ó», «é»…). */
const FORBIDDEN = new RegExp(
  [
    'noche',
    'nocturn',
    'madrugada',
    'alerta',
    'alarma',
    '(?<![a-záéíóúüñ])rob(o|os|ó|é|ar|aron|ado|ados|ada|adas)(?![a-záéíóúüñ])',
    '(?<![a-záéíóúüñ])hurt',
    '(?<![a-záéíóúüñ])ladr[oó]n',
    'monitor',
    'rastre',
    'rastro',
    'vigila',
    'seguimiento',
    'revis',
    'sospech',
    'riesgo',
    'auditor',
  ].join('|'),
  'i',
);

function plistString(key: string): string {
  const match = new RegExp(
    `<key>${key}</key>\\s*<string>([^<]*)</string>`,
  ).exec(plist);
  if (!match) throw new Error(`${key} is not in Info.plist`);
  return match[1];
}

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    return [true, false].flatMap(flag => allStrings(value(flag)));
  }
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(allStrings);
  }
  return [];
}

describe('what a person reads about the farm-entry record', () => {
  const texts = [
    ...allStrings(PRESENCE_INTRO_TEXTS),
    ...allStrings(PRESENCE_CHOICE_TEXTS),
    plistString('NSLocationWhenInUseUsageDescription'),
    plistString('NSLocationAlwaysAndWhenInUseUsageDescription'),
  ];

  it('never names the night, alerts, thefts, monitoring, tracking or what gets looked at', () => {
    expect(texts.length).toBeGreaterThan(10);
    expect(texts.filter(text => FORBIDDEN.test(text))).toEqual([]);
  });

  it('the rule catches what it should', () => {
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
    ]) {
      expect([bad, FORBIDDEN.test(bad)]).toEqual([bad, true]);
    }
    // Words that only contain one of them are fine.
    for (const good of ['comprobar que marcas', 'aprobado', 'probar']) {
      expect([good, FORBIDDEN.test(good)]).toEqual([good, false]);
    }
  });

  it('iOS asks with the reviewed words, in Spanish, naming attendance too', () => {
    // One string for both uses of the position while in use: attendance's check-in and the record.
    expect(plistString('NSLocationWhenInUseUsageDescription')).toBe(
      'Klima Onsite usa tu ubicación para comprobar que marcas la asistencia en el proyecto y para anotar cuándo entras y sales de las minigranjas de la empresa. Así te recuerda marcar y cuenta bien tus horas.',
    );
    expect(plistString('NSLocationAlwaysAndWhenInUseUsageDescription')).toBe(
      'Para anotar cuándo entras y sales de las minigranjas aunque la app esté cerrada: así te recuerda marcar, cuenta bien tus horas y ayuda a la seguridad de las instalaciones. Lejos de las minigranjas no anota nada.',
    );
  });
});
