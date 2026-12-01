import { Dimensions } from 'react-native';

const SCREEN_W = Dimensions.get('window').width;

export const Colors = {
  background: '#F9FAFB',
  paper: '#FFFFFF',
  // Antes #0E85BD / #E7F2F7 — retokenizado a la paleta Solé del rediseño de
  // Figma: navy como color de acción y celeste translúcido como fondo de acento.
  primary: '#152644',
  // Equivalente SÓLIDO de rgba(133,210,244,0.15) sobre blanco. Debe ser opaco:
  // en Android, elevation dibuja la sombra detrás del view y un fondo
  // translúcido la deja ver como una mancha gris (artefacto en los badges).
  primaryLight: '#EDF8FD',
  textPrimary: '#111827',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',
  success: '#10B981',
  successLight: '#D1FAE5',
  warning: '#F59E0B',
  warningLight: '#FEF3C7',
  error: '#EF4444',
  errorLight: '#FEE2E2',
  border: '#E5E7EB',
  divider: '#F3F4F6',
  // Marca Solé (rediseño de Figma "app Solé")
  brandNavy: '#152644',
  brandLime: '#E2FF65',
  brandSky: '#8CC3E1',
  brandSkyLight: '#EDF8FD',
  brandNavyText: '#F3F8FC',
  brandGreen: '#ADDD05',
  brandGreenLight: '#F7FDDD',
  brandDot: '#D5FF1A',
  redAlert: '#F02450',
  redAlertLight: '#FFEFF3',
  // Estados "hecho" de Check-In / Check-Out (Figma "app Solé" nodo 331:475):
  // entrada en verde lima, salida en índigo — un color por caso.
  brandIndigo: '#1D3663',      // brand/indigo/300
  brandIndigoLight: '#E5EBF8', // brand/indigo/50
  brandLimeBorder: '#DCFF42',  // brand/green/500
};

export const Shadows = {
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    elevation: 4,
  },
  lg: {
    shadowColor: '#152644',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  /** Responsive screen-edge horizontal padding — 16px on narrow phones, 24px otherwise */
  ph: SCREEN_W < 380 ? 16 : SCREEN_W < 420 ? 20 : 24,
};

export const Radii = {
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  full: 9999,
};
