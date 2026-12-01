/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { BUTTON_HEIGHT } from '../../src/ui/BigActionButton';
import {
  JORNADA_COLORS as C,
  JORNADA_TYPE,
  PRESS_SETTLE_MS,
  TONE_COLOR,
  TextRole,
  TextTone,
} from '../../src/ui/tokens';

/** WCAG 2.x relative luminance and contrast ratio, computed here: nothing else needs them. */
function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const TEXT_MINIMUM = 7;

describe('Jornada tokens', () => {
  it('every text tone reaches 7:1 on the background it is used on', () => {
    const pairs: [string, string, string][] = [
      ...[
        TextTone.DEFAULT,
        TextTone.SOFT,
        TextTone.SUCCESS,
        TextTone.DANGER,
      ].map((tone): [string, string, string] => [
        `${tone} on fondo`,
        TONE_COLOR[tone],
        C.fondo,
      ]),
      ['tinta on fondoSuave', C.tinta, C.fondoSuave],
      ['tintaSuave on fondoSuave', C.tintaSuave, C.fondoSuave],
      ['tinta on aviso', C.tinta, C.aviso],
      ['tintaSuave on aviso', C.tintaSuave, C.aviso],
      ['tinta on exitoFondo', C.tinta, C.exitoFondo],
      ['tintaSuave on exitoFondo', C.tintaSuave, C.exitoFondo],
      ['tinta on peligroFondo', C.tinta, C.peligroFondo],
      ['tintaSuave on peligroFondo', C.tintaSuave, C.peligroFondo],
      ['avisoTinta on fondo', C.avisoTinta, C.fondo],
      ['sobreMarca on marca', TONE_COLOR[TextTone.ON_BRAND], C.marca],
      ['sobreMarca on grabando', C.sobreMarca, C.grabando],
      ['marca on acento', C.marca, C.acento],
      [
        'camaraTinta on camaraFondo',
        TONE_COLOR[TextTone.ON_CAMERA],
        C.camaraFondo,
      ],
      ['camaraAcento on camaraFondo', C.camaraAcento, C.camaraFondo],
    ];
    for (const [name, foreground, background] of pairs) {
      expect([name, contrast(foreground, background) >= TEXT_MINIMUM]).toEqual([
        name,
        true,
      ]);
    }
  });

  it('every tone has a color and the borders and focus ring that carry state reach 3:1', () => {
    expect(Object.values(TextTone).every(tone => TONE_COLOR[tone])).toBe(true);
    expect(contrast(C.tinta, C.fondo)).toBeGreaterThanOrEqual(3);
    expect(contrast(C.peligro, C.fondo)).toBeGreaterThanOrEqual(3);
    expect(contrast(C.foco, C.fondo)).toBeGreaterThanOrEqual(3);
  });

  it('every type role is at least 18 sp', () => {
    for (const role of Object.values(TextRole)) {
      expect([role, JORNADA_TYPE[role].fontSize >= 18]).toEqual([role, true]);
      expect(JORNADA_TYPE[role].lineHeight).toBeGreaterThan(
        JORNADA_TYPE[role].fontSize,
      );
    }
  });

  it('the type scale is the one of the design', () => {
    expect(JORNADA_TYPE[TextRole.DISPLAY]).toEqual({
      fontSize: 48,
      lineHeight: 52,
      fontWeight: '700',
    });
    expect(JORNADA_TYPE[TextRole.BODY]).toEqual({
      fontSize: 18,
      lineHeight: 24,
      fontWeight: '400',
    });
    expect(JORNADA_TYPE[TextRole.LABEL].fontWeight).toBe('600');
  });

  it('every button height is at least 56 dp', () => {
    expect(Object.values(BUTTON_HEIGHT).every(height => height >= 56)).toBe(
      true,
    );
    expect(BUTTON_HEIGHT).toEqual({ l: 56, xl: 64, door: 80 });
  });

  it("PRESS_SETTLE_MS matches the web's SCREEN_SETTLE_MS", () => {
    const source = fs.readFileSync(
      path.resolve(
        __dirname,
        '..',
        '..',
        'web/app/features/reports/recording.ts',
      ),
      'utf8',
    );
    const match = /export const SCREEN_SETTLE_MS\s*=\s*([\d_]+)/.exec(source);
    expect(match).not.toBeNull();
    expect(PRESS_SETTLE_MS).toBe(
      Number((match as RegExpExecArray)[1].replace(/_/g, '')),
    );
  });
});
