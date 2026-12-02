/**
 * Jornada, the design system of the field screens (UX §6.2–6.4), in the skin
 * of the attendance app (identidad §1.3): its navy, lime and sky, its pills
 * and cards — with text of at least 18 sp at 7:1 and targets of 56 dp. Five
 * colours are the attendance's own tone darkened just enough to read at 7:1
 * (`tintaSuave`, `grabando`, `exito`, `avisoTinta`, `peligro`). Light theme only.
 */
export const JORNADA_COLORS = {
  fondo: '#FFFFFF',
  fondoSuave: '#EDF8FD',
  tinta: '#111827',
  tintaSuave: '#475467',
  /** Decorative lines only: never text, never a border that carries state. */
  divisor: '#E5E7EB',
  marca: '#152644',
  sobreMarca: '#FFFFFF',
  /** Under navy text, or as a border: never a line or text on white. */
  acento: '#E2FF65',
  grabando: '#9F1239',
  grabandoAnillo: '#FECDD3',
  exito: '#365314',
  exitoFondo: '#F7FDDD',
  aviso: '#FEF3C7',
  avisoTinta: '#7C2D12',
  peligro: '#991B1B',
  peligroFondo: '#FEE2E2',
  foco: '#1D3663',
  velo: 'rgba(17, 24, 39, 0.5)',
  camaraFondo: '#000000',
  camaraTinta: '#FFFFFF',
  camaraAcento: '#8CC3E1',
  /** The attendance's «Check-Out» done card. */
  marcaSuave: '#E5EBF8',
  /** The attendance's «Check-In» done border: decorative, the text says the state. */
  acentoBorde: '#DCFF42',
  /** The edge of a sky card (`fondoSuave`): decorative. */
  cieloBorde: '#8CC3E1',
  tarjetaVerde: '#E9F8E1',
  tarjetaAzul: '#E5F1F8',
  tarjetaLima: '#F8FFE9',
  /** The faint edge of a white card or pill (the attendance's `divider`): decorative, the shadow and the text carry the shape. */
  divisorSuave: '#F3F4F6',
  /** The soft edge of a warn card: decorative. */
  avisoBorde: '#FCD34D',
  /** The soft edge of an exit card (`marcaSuave`): decorative. */
  marcaSuaveBorde: '#C7D2EE',
} as const;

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
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 4.5,
    elevation: 2,
  },
  /** The small chip on a registry card: the time, «Marcar». */
  chip: {
    shadowColor: '#6B7280',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 3.1,
    elevation: 1,
  },
  /** The floating bar, a little above the cards. */
  barra: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 4,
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
