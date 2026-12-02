/**
 * @jest-environment node
 *
 * The system's own permission texts for the farm-entry record, on iOS: the
 * reviewed words, in Spanish. (Every word a person may read — these too —
 * meets the owner's rule in one guard: `__tests__/repo/forbidden-words.test.ts`.)
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..', '..');
const plist = fs.readFileSync(
  path.join(root, 'ios', 'Facial', 'Info.plist'),
  'utf8',
);

function plistString(key: string): string {
  const match = new RegExp(
    `<key>${key}</key>\\s*<string>([^<]*)</string>`,
  ).exec(plist);
  if (!match) throw new Error(`${key} is not in Info.plist`);
  return match[1];
}

describe('what a person reads about the farm-entry record', () => {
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
