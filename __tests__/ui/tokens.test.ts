/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { BUTTON_HEIGHT } from '../../src/ui/BigActionButton';
import {
  JORNADA_COLORS as C,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_TYPE,
  PRESS_SETTLE_MS,
  TONE_COLOR,
  TextRole,
  TextTone,
} from '../../src/ui/tokens';
import { contrast } from '../../test-support/contrast';

const root = path.resolve(__dirname, '..', '..');

const TEXT_MINIMUM = 7;
const STATE_MINIMUM = 3;

/** The tones a body of text is written in; the brand and camera tones live on their own backgrounds. */
const BODY_TONES = [
  TextTone.DEFAULT,
  TextTone.SOFT,
  TextTone.SUCCESS,
  TextTone.DANGER,
  TextTone.WARNING,
];

type Pair = [name: string, foreground: string, background: string];

function below(pairs: readonly Pair[], minimum: number): string[] {
  return pairs
    .filter(
      ([, foreground, background]) =>
        contrast(foreground, background) < minimum,
    )
    .map(([name]) => name);
}

describe('Jornada tokens, Solé skin (identidad §1.3)', () => {
  it('every text tone reaches 7:1 on fondo, fondoSuave and exitoFondo', () => {
    const pairs = [C.fondo, C.fondoSuave, C.exitoFondo].flatMap(background =>
      BODY_TONES.map(
        (tone): Pair => [
          `${tone} on ${background}`,
          TONE_COLOR[tone],
          background,
        ],
      ),
    );
    expect(below(pairs, TEXT_MINIMUM)).toEqual([]);
  });

  it('on aviso every tone but the soft one reaches 7:1, so the soft one is never written there', () => {
    const pairs = BODY_TONES.filter(tone => tone !== TextTone.SOFT).map(
      (tone): Pair => [`${tone} on aviso`, TONE_COLOR[tone], C.aviso],
    );
    expect(below(pairs, TEXT_MINIMUM)).toEqual([]);
    expect(contrast(TONE_COLOR[TextTone.SOFT], C.aviso)).toBeLessThan(
      TEXT_MINIMUM,
    );
  });

  it('the text on the brand, recording, accent, tinted and camera backgrounds reaches 7:1', () => {
    const pairs: Pair[] = [
      ['sobreMarca on marca', TONE_COLOR[TextTone.ON_BRAND], C.marca],
      ['sobreMarca on grabando', C.sobreMarca, C.grabando],
      ['marca on acento', C.marca, C.acento],
      ['tinta on marcaSuave', C.tinta, C.marcaSuave],
      ['tinta on peligroFondo', C.tinta, C.peligroFondo],
      ['tinta on tarjetaVerde', C.tinta, C.tarjetaVerde],
      ['tinta on tarjetaAzul', C.tinta, C.tarjetaAzul],
      ['tinta on tarjetaLima', C.tinta, C.tarjetaLima],
      [
        'camaraTinta on camaraFondo',
        TONE_COLOR[TextTone.ON_CAMERA],
        C.camaraFondo,
      ],
      ['camaraAcento on camaraFondo', C.camaraAcento, C.camaraFondo],
    ];
    expect(below(pairs, TEXT_MINIMUM)).toEqual([]);
  });

  it('the borders and the focus ring that carry state reach 3:1', () => {
    const pairs: Pair[] = [
      ['marca on fondo', C.marca, C.fondo],
      ['peligro on fondo', C.peligro, C.fondo],
      ['foco on fondo', C.foco, C.fondo],
      ['avisoTinta on aviso', C.avisoTinta, C.aviso],
    ];
    expect(below(pairs, STATE_MINIMUM)).toEqual([]);
  });

  it('divisor is never a text tone', () => {
    expect(Object.values(TONE_COLOR)).not.toContain(C.divisor);
    expect(contrast(C.divisor, C.fondo)).toBeLessThan(STATE_MINIMUM);
  });

  it('every tone has a color', () => {
    expect(Object.values(TextTone).every(tone => TONE_COLOR[tone])).toBe(true);
  });

  it("the brand colors are the attendance's", () => {
    // Read as text: src/ui may not import the attendance module.
    const theme = fs.readFileSync(
      path.join(root, 'src/facial/constants/theme.ts'),
      'utf8',
    );
    const value = (key: string) =>
      new RegExp(`\\b${key}:\\s*'(#[0-9A-Fa-f]{6})'`).exec(theme)?.[1];
    expect({
      marca: C.marca,
      acento: C.acento,
      camaraAcento: C.camaraAcento,
      cieloBorde: C.cieloBorde,
      exitoFondo: C.exitoFondo,
      marcaSuave: C.marcaSuave,
      acentoBorde: C.acentoBorde,
      fondoSuave: C.fondoSuave,
    }).toEqual({
      marca: value('brandNavy'),
      acento: value('brandLime'),
      camaraAcento: value('brandSky'),
      cieloBorde: value('brandSky'),
      exitoFondo: value('brandGreenLight'),
      marcaSuave: value('brandIndigoLight'),
      acentoBorde: value('brandLimeBorder'),
      fondoSuave: value('brandSkyLight'),
    });
  });

  it('buttons are pills, text fields are not, cards are the attendance’s 23 dp and its chips 11', () => {
    expect(JORNADA_RADIUS).toEqual({
      control: 9999,
      campo: 12,
      tarjeta: 23,
      chip: 11,
      sheet: 24,
    });
  });

  it('cards and sheets carry the soft shadows of the attendance', () => {
    expect(JORNADA_SHADOW.tarjeta).toEqual({
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.04,
      shadowRadius: 4.5,
      elevation: 2,
    });
    // The floating bar sits a little above the cards: still the attendance's `md` shadow.
    expect(JORNADA_SHADOW.barra).toEqual({
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.07,
      shadowRadius: 10,
      elevation: 4,
    });
    expect(JORNADA_SHADOW.hoja.shadowColor).toBe(C.marca);
  });

  it('every type role is at least 18 sp', () => {
    for (const role of Object.values(TextRole)) {
      expect([role, JORNADA_TYPE[role].fontSize >= 18]).toEqual([role, true]);
      expect(JORNADA_TYPE[role].lineHeight).toBeGreaterThan(
        JORNADA_TYPE[role].fontSize,
      );
    }
  });

  it('the type scale keeps its sizes, with the heavy titles of the attendance', () => {
    expect(JORNADA_TYPE[TextRole.DISPLAY]).toEqual({
      fontSize: 48,
      lineHeight: 52,
      fontWeight: '900',
    });
    expect(JORNADA_TYPE[TextRole.TITLE_XL].fontWeight).toBe('800');
    expect(JORNADA_TYPE[TextRole.TITLE].fontWeight).toBe('800');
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
      path.join(root, 'web/app/features/reports/recording.ts'),
      'utf8',
    );
    const match = /export const SCREEN_SETTLE_MS\s*=\s*([\d_]+)/.exec(source);
    expect(match).not.toBeNull();
    expect(PRESS_SETTLE_MS).toBe(
      Number((match as RegExpExecArray)[1].replace(/_/g, '')),
    );
  });
});
