/** Jornada, the design system of the field screens (UX §6.2–6.4). Light theme only. */
export const JORNADA_COLORS = {
  fondo: '#FFFFFF',
  fondoSuave: '#F3F5F8',
  tinta: '#0B1220',
  tintaSuave: '#3A4556',
  divisor: '#C7CDD6',
  marca: '#152644',
  sobreMarca: '#FFFFFF',
  acento: '#E2FF65',
  grabando: '#A30D0D',
  grabandoAnillo: '#FFC9C9',
  exito: '#14532D',
  exitoFondo: '#DCFCE7',
  aviso: '#FFF0C2',
  avisoTinta: '#7A2E00',
  peligro: '#A11212',
  peligroFondo: '#FDE2E2',
  foco: '#1D3E8A',
  velo: 'rgba(11, 18, 32, 0.5)',
  camaraFondo: '#000000',
  camaraTinta: '#FFFFFF',
  camaraAcento: '#8CC3E1',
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
  ON_BRAND = 'on_brand',
  ON_CAMERA = 'on_camera',
}

export interface TypeStyle {
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '600' | '700';
}

export const JORNADA_TYPE: Record<TextRole, TypeStyle> = {
  [TextRole.DISPLAY]: { fontSize: 48, lineHeight: 52, fontWeight: '700' },
  [TextRole.TITLE_XL]: { fontSize: 28, lineHeight: 32, fontWeight: '700' },
  [TextRole.TITLE]: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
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
export const JORNADA_RADIUS = { control: 12, sheet: 20 } as const;
export const JORNADA_BORDER = { control: 2, focus: 3 } as const;
export const MAX_FONT_SCALE = 1.4;
/** The web's SCREEN_SETTLE_MS (web/app/features/reports/recording.ts), copied: src/ui cannot import ~/. */
export const PRESS_SETTLE_MS = 1000;
