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
import { PRESENCE_INTRO_TEXTS } from '../../../src/onsite/presence/texts';

const root = path.resolve(__dirname, '..', '..', '..');
const plist = fs.readFileSync(
  path.join(root, 'ios', 'Facial', 'Info.plist'),
  'utf8',
);

const FORBIDDEN =
  /noche|nocturn|madrugada|alerta|alarma|robo|robar|hurt|ladr|monitor|rastre|rastro|vigila|seguimiento|revis|sospech|riesgo|auditor/i;

function plistString(key: string): string {
  const match = new RegExp(
    `<key>${key}</key>\\s*<string>([^<]*)</string>`,
  ).exec(plist);
  if (!match) throw new Error(`${key} is not in Info.plist`);
  return match[1];
}

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(allStrings);
  }
  return [];
}

describe('what a person reads about the farm-entry record', () => {
  const texts = [
    ...allStrings(PRESENCE_INTRO_TEXTS),
    plistString('NSLocationWhenInUseUsageDescription'),
    plistString('NSLocationAlwaysAndWhenInUseUsageDescription'),
  ];

  it('never names the night, alerts, thefts, monitoring, tracking or what gets looked at', () => {
    expect(texts.length).toBeGreaterThan(8);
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
    ]) {
      expect([bad, FORBIDDEN.test(bad)]).toEqual([bad, true]);
    }
  });

  it('iOS asks with the approved words of the design (R.6.4), in Spanish', () => {
    expect(plistString('NSLocationWhenInUseUsageDescription')).toBe(
      'Klima Onsite anota cuándo entras y sales de las minigranjas de la empresa para recordarte marcar y contar bien tus horas.',
    );
    expect(plistString('NSLocationAlwaysAndWhenInUseUsageDescription')).toBe(
      'Para anotar cuándo entras y sales de las minigranjas aunque la app esté cerrada: así te recuerda marcar, cuenta bien tus horas y ayuda a la seguridad de las instalaciones. Lejos de las minigranjas no anota nada.',
    );
  });
});
