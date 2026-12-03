import { values } from '@klima-ds/tokens';

/**
 * Jornada, the design system of the field screens (UX §6.2–6.4), in the skin
 * of the attendance app (identidad §1.3) — and now in the colours of the
 * company's design system: every colour here is read from `@klima-ds/tokens`
 * (brand «Solé», light mode), none is typed by hand. Its sole scales are the
 * attendance's own navy (indigo), lime (green) and sky (blue). Text keeps the
 * field's rule: at least 18 sp, and the tones that carry words read at 7:1
 * (`tokens.test.ts`). Light theme only.
 */
const DS = values.light;

/** `#RRGGBB` of the design system with an alpha, as `rgba(...)`: a scrim has no token of its own. */
function withAlpha(hex: string, alpha: number): string {
  const channel = (offset: number): number =>
    parseInt(hex.slice(offset, offset + 2), 16);
  return `rgba(${channel(1)}, ${channel(3)}, ${channel(5)}, ${alpha})`;
}

export const JORNADA_COLORS = {
  fondo: DS['color.neutral.0'],
  /** The informational card: sky, blue-50. */
  fondoSuave: DS['brand.sole.blue.50'],
  tinta: DS['color.neutral.900'],
  tintaSuave: DS['color.neutral.600'],
  /** Decorative lines only: never text, never a border that carries state. */
  divisor: DS['color.border.default'],
  /** The primary action: `color.action.primary` of brand Solé is indigo-400. */
  marca: DS['brand.sole.indigo.400'],
  sobreMarca: DS['color.neutral.0'],
  /** The foreground of a filled primary action (`action-primary-foreground`, green-400): lime on navy. */
  sobreAccion: DS['brand.sole.green.400'],
  /** Under navy text, or as a border: never a line or text on white. */
  acento: DS['brand.sole.green.400'],
  grabando: DS['color.red.600'],
  grabandoAnillo: DS['color.red.300'],
  /** Done / positive: text on the green family. */
  exito: DS['brand.sole.green.950'],
  exitoFondo: DS['brand.sole.green.100'],
  aviso: DS['color.yellow.200'],
  avisoTinta: DS['color.yellow.800'],
  peligro: DS['color.red.700'],
  peligroFondo: DS['color.red.100'],
  foco: DS['brand.sole.indigo.300'],
  velo: withAlpha(DS['color.neutral.900'], 0.5),
  camaraFondo: DS['color.neutral.950'],
  camaraTinta: DS['color.neutral.0'],
  camaraAcento: DS['brand.sole.blue.400'],
  /** The exit card: indigo-50. */
  marcaSuave: DS['brand.sole.indigo.50'],
  /** The «Check-In» done border: decorative, the text says the state. */
  acentoBorde: DS['brand.sole.green.500'],
  /** The edge of a sky card (`fondoSuave`): decorative. */
  cieloBorde: DS['brand.sole.blue.200'],
  /** The faint edge of a white card or pill: decorative, the shadow and the text carry the shape. */
  divisorSuave: DS['color.border.subtle'],
  /** The thin edge of a white card, readable in the sun next to its soft shadow (neutral-400: 2.5:1 on white). */
  bordeTarjeta: DS['color.neutral.400'],
  /** A disabled control: a grey fill with a grey edge and dark-grey words (neutral-700 on neutral-200: 7:1), plainly not the active one. */
  desactivadoFondo: DS['color.neutral.200'],
  desactivadoBorde: DS['color.neutral.400'],
  desactivadoTinta: DS['color.neutral.700'],
  /** The soft edge of a warn card: decorative. */
  avisoBorde: DS['color.yellow.300'],
  /** The soft edge of an exit card (`marcaSuave`): decorative. */
  marcaSuaveBorde: DS['brand.sole.indigo.100'],
} as const;

/**
 * The family of every text. `undefined` is the system font, as today; the
 * design system's brand font is Montserrat (`brand.sole.font.family.base`) and
 * switching is this one line plus the font assets (see the design-system
 * report). Never set a `fontFamily` anywhere else.
 */
export const JORNADA_FONT: { fontFamily: string | undefined } = {
  fontFamily: undefined,
};

/** The one stroke colour of every line icon of the attendance (a picture tinted with it), as the Feather glyphs. */
export const ICON_STROKE = JORNADA_COLORS.marca;

export enum TextRole {
  DISPLAY = 'display',
  TITLE_XL = 'title_xl',
  TITLE = 'title',
  HEADING = 'heading',
  BODY_LG = 'body_lg',
  BODY = 'body',
  LABEL = 'label',
}

export enum TextTone {
  DEFAULT = 'default',
  SOFT = 'soft',
  SUCCESS = 'success',
  DANGER = 'danger',
  /** Something to look at, on white or on `aviso`. */
  WARNING = 'warning',
  ON_BRAND = 'on_brand',
  /** On a filled primary action: lime on navy (`action-primary-foreground`). */
  ON_ACTION = 'on_action',
  /** On a disabled control: dark grey on its grey fill. */
  DISABLED = 'disabled',
  ON_CAMERA = 'on_camera',
}

export interface TypeStyle {
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '600' | '700' | '800' | '900';
}

export const JORNADA_TYPE: Record<TextRole, TypeStyle> = {
  [TextRole.DISPLAY]: { fontSize: 48, lineHeight: 52, fontWeight: '900' },
  [TextRole.TITLE_XL]: { fontSize: 28, lineHeight: 32, fontWeight: '800' },
  [TextRole.TITLE]: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  [TextRole.HEADING]: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  [TextRole.BODY_LG]: { fontSize: 20, lineHeight: 26, fontWeight: '400' },
  [TextRole.BODY]: { fontSize: 18, lineHeight: 24, fontWeight: '400' },
  [TextRole.LABEL]: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
};

export const TONE_COLOR: Record<TextTone, string> = {
  [TextTone.DEFAULT]: JORNADA_COLORS.tinta,
  [TextTone.SOFT]: JORNADA_COLORS.tintaSuave,
  [TextTone.SUCCESS]: JORNADA_COLORS.exito,
  [TextTone.DANGER]: JORNADA_COLORS.peligro,
  [TextTone.WARNING]: JORNADA_COLORS.avisoTinta,
  [TextTone.ON_BRAND]: JORNADA_COLORS.sobreMarca,
  [TextTone.ON_ACTION]: JORNADA_COLORS.sobreAccion,
  [TextTone.DISABLED]: JORNADA_COLORS.desactivadoTinta,
  [TextTone.ON_CAMERA]: JORNADA_COLORS.camaraTinta,
};

export const JORNADA_SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;
export const SCREEN_GUTTER = 16;
/**
 * Buttons, pills and the floating bar are full pills; a text field is not (a
 * pill box reads as a button); cards are the attendance's 23 dp, its chips 11.
 */
export const JORNADA_RADIUS = {
  control: 9999,
  campo: 12,
  tarjeta: 23,
  chip: 11,
  sheet: 24,
} as const;
/** The grey 1.5 dp edge of the attendance does not show in the sun: controls keep 2 dp. */
export const JORNADA_BORDER = { control: 2, focus: 3, tarjeta: 1 } as const;
/**
 * The attendance's soft shadows: cards, pills and the floating bar are drawn
 * by a shadow and a faint edge (`divisorSuave`), never by a hard border.
 */
export const JORNADA_SHADOW = {
  tarjeta: {
    shadowColor: DS['color.neutral.950'],
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 4.5,
    elevation: 2,
  },
  /** The small chip on a registry card: the time, «Marcar». */
  chip: {
    shadowColor: DS['color.neutral.500'],
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 3.1,
    elevation: 1,
  },
  hoja: {
    shadowColor: JORNADA_COLORS.marca,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
} as const;
export const MAX_FONT_SCALE = 1.4;
/** The field's rule: no text under 18 sp, not even shrunk to fit. */
export const MIN_TEXT_SP = 18;
/**
 * How far a button's verb that must keep to one line (FOTO, ENVIAR) may shrink
 * to fit on a narrow phone or at a large font scale: a 24 sp verb never goes
 * under 18 sp, and text already at 18 sp never shrinks (`MIN_TEXT_SP`).
 */
export const MIN_FIT_SCALE = 0.75;
/** The web's SCREEN_SETTLE_MS (web/app/features/reports/recording.ts), copied: src/ui cannot import ~/. */
export const PRESS_SETTLE_MS = 1000;
