/** The words of «Inventario hablado» on the phone: plain, short, about the work. PROPUESTOS: the owner approves them. */
import { DictationRefusal } from './dictation-verdict';

export const INVENTORY_TEXTS = {
  /** The card on the storekeeper's home. */
  cardTitle: 'Inventario',
  cardLine: 'Di lo que entró o salió del almacén.',
  cardAction: 'Dictar movimientos',
  cardQueued: (count: number) =>
    count === 1
      ? '1 grabación esperando señal.'
      : `${count} grabaciones esperando señal.`,
  cardWaiting: (count: number) =>
    count === 1
      ? 'Tienes 1 movimiento por confirmar.'
      : `Tienes ${count} movimientos por confirmar.`,
  cardRefused: 'Una grabación no se pudo enviar.',

  /** The screen: its title and the way back. */
  title: 'Inventario',
  back: 'Volver',

  /** Recording. */
  dictate: 'Dictar movimientos',
  stop: 'Terminar',
  starting: 'Abriendo el micrófono…',
  recording: 'Grabando…',
  saving: 'Guardando la grabación…',
  example: 'Di, por ejemplo: llegaron 40 paneles, salieron 12 para la mesa 3.',
  recordedQueued: 'Grabación guardada. Se envía sola cuando haya señal.',
  sending: 'Enviando lo que dijiste…',
  unread: 'Una grabación todavía no se pudo leer. Se intenta de nuevo sola.',
  /** The server gave a recording up after three tries: it is out of the queue, and she says it again. */
  unreadable: 'No pudimos entender esta grabación. Díctala de nuevo.',
  nothingUnderstood: 'No entendí ningún movimiento. Prueba otra vez, más cerca.',
  refusals: {
    [DictationRefusal.NOT_ALLOWED]: 'No tienes una obra asignada para dictar.',
    [DictationRefusal.INVALID_AUDIO]: 'La grabación no se pudo leer.',
  } satisfies Record<DictationRefusal, string>,
  refusedLine: (why: string) => `Una grabación no se pudo enviar. ${why}`,
  discardRefused: 'Descartar la grabación',
  discardFailed: 'No se pudo descartar. Intenta de nuevo.',
  saveFailed: 'No se pudo guardar la grabación en el teléfono.',

  /** What was understood. */
  reviewOpen: (count: number) =>
    count === 1
      ? 'Ver el movimiento que entendí'
      : `Ver los ${count} movimientos que entendí`,
  reviewTitle: 'Esto fue lo que entendí',
  reviewHint: 'Mira cada movimiento antes de guardar.',
  saveAll: 'Guardar todo',
  savingAll: 'Guardando…',
  edit: 'Editar',
  discard: 'Descartar',
  missingQuantity: 'Falta la cantidad',
  missingSome: (count: number) =>
    count === 1
      ? 'Falta la cantidad en 1 movimiento. Toca Editar.'
      : `Falta la cantidad en ${count} movimientos. Toca Editar.`,
  needSignal: 'Para guardar necesitas señal.',
  notSaved: 'No se pudo guardar. Intenta de nuevo.',
  noneLeft: 'No queda nada por confirmar.',

  /** Editing one movement. */
  editTitle: 'Editar movimiento',
  kindLabel: 'Tipo',
  directionLabel: 'El ajuste',
  quantityLabel: 'Cantidad',
  quantityPlaceholder: '0',
  unitLabel: 'Unidad',
  unitOtherLabel: '¿Cuál unidad?',
  itemLabel: 'Artículo',
  placeLabel: 'A dónde o de dónde',
  placePlaceholder: 'Mesa 3',
  done: 'Listo',
  cancel: 'Cancelar',
  editNeedsItem: 'Falta el artículo.',
  /** «¿1,5 o 1.500?»: the two ways to read what she typed. */
  editAmbiguousQuantity: (decimal: string, thousands: string) =>
    `¿${decimal} o ${thousands}? Escríbelo con coma para los decimales: 1,5.`,
  editNeedsQuantity: 'Pon la cantidad: un número mayor que cero.',
  editNeedsUnit: 'Escribe cuál es la unidad.',

  /** Saved. */
  savedTitle: 'Guardado',
  saved: (kept: number, discarded: number) => {
    const first = kept === 1 ? 'Guardaste 1 movimiento.' : `Guardaste ${kept} movimientos.`;
    if (discarded === 0) return first;
    return `${first} ${discarded === 1 ? 'Descartaste 1.' : `Descartaste ${discarded}.`}`;
  },

  /** The day's movements and the stock. */
  todayTitle: 'Movimientos de hoy',
  todayEmpty: 'Hoy todavía no hay movimientos guardados.',
  balancesTitle: 'Cuánto hay de cada cosa',
  balancesEmpty: 'Todavía no hay nada contado.',
  more: 'Ver más',
  loadFailed: 'No se pudo cargar. Mira si hay señal.',
  loading: 'Cargando…',
  noObra: 'Necesitas una obra asignada para usar el inventario.',
} as const;
