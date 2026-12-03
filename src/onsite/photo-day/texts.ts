/** The words of «Foto del día»: plain, short, and about the work — never about who looks at what. */
import {
  PhotoRefusal,
  PHOTO_POINT_HINT_MAX,
  PHOTO_POINT_NAME_MAX,
} from '~/features/fotograma/rules';

export const PHOTO_TEXTS = {
  cardTitle: 'Foto del día',
  /** `Foto del día · Entrada` */
  cardTitleOf: (point: string) => `Foto del día · ${point}`,
  askLine: 'Una foto al día, desde el mismo lugar.',
  takePhoto: 'Tomar foto',
  covered: 'Lista por hoy',
  queued: 'Guardada en el teléfono. Se envía cuando haya señal.',
  refusedLine: (why: string) => `No se pudo enviar una foto. ${why}`,
  discard: 'Descartar',
  createLine: 'Una foto al día desde el mismo lugar arma el avance de la obra.',
  createPoint: 'Crear un punto de foto',

  createTitle: 'Nuevo punto de foto',
  nameLabel: 'Nombre del punto',
  namePlaceholder: 'Entrada',
  nameMax: `Hasta ${PHOTO_POINT_NAME_MAX} letras.`,
  hintLabel: 'Pista para encontrar el lugar (opcional)',
  hintPlaceholder: 'Desde el portón, mirando a la mesa 1',
  hintMax: `Hasta ${PHOTO_POINT_HINT_MAX} letras.`,
  takeReference: 'Tomar la foto de referencia',
  retakeReference: 'Tomar otra',
  referenceTaken: 'Foto de referencia lista.',
  savePoint: 'Guardar punto',
  savingPoint: 'Guardando…',
  needName: 'Ponle un nombre al punto.',
  needReference: 'Falta la foto de referencia.',
  needSignal: 'Necesitas señal para crear el punto. Intenta de nuevo con señal.',
  pointNotSaved: 'No se pudo guardar el punto. Intenta de nuevo.',
  cancel: 'Cancelar',
  back: 'Volver',

  /** Over the camera, with the reference as a ghost. */
  matchGuide: 'Párate donde se tomó la primera foto y haz coincidir la silueta.',
  referenceGuide: 'Párate donde se va a tomar la foto cada día y toma la referencia.',
  hideGhost: 'Ocultar guía',
  showGhost: 'Mostrar guía',
  otherFraming: 'Otro encuadre',
  sameFraming: 'Volver al mismo encuadre',
  otherFramingLine: 'Toma la foto como puedas. Cuenta para hoy.',
  noReference: 'Este teléfono todavía no tiene la foto de referencia. Toma la foto desde el mismo lugar de siempre.',
  shutter: 'Tomar la foto',

  /** Why the server refused a photo for good, in plain words. */
  refusals: {
    [PhotoRefusal.POINT_RETIRED]: 'Ese punto de foto ya se retiró.',
    [PhotoRefusal.NOT_ALLOWED]: 'Ya no estás en esa obra.',
    [PhotoRefusal.NOT_FOUND]: 'Ese punto de foto ya no existe.',
    [PhotoRefusal.TOO_OLD]: 'La foto es muy antigua para enviarla.',
    [PhotoRefusal.TIME_FUTURE]: 'La hora del teléfono no es la correcta.',
    [PhotoRefusal.INVALID_PHOTO]: 'La foto no se pudo leer.',
  } satisfies Record<PhotoRefusal, string>,

  useAsReference: 'Usar esta como referencia',
  askReference: '¿Cambiar la referencia por esta foto? Las fotos de antes se conservan.',
  confirmReference: 'Sí, cambiarla',
  keepReference: 'No',
  referenceChosen: 'Esta foto será la referencia del punto.',
  undoReference: 'Dejar la referencia como está',

  confirmTitle: 'Así quedó',
  reference: 'Referencia',
  today: 'Hoy',
  send: 'Enviar foto',
  retake: 'Repetir',
  sentQueued: 'Guardada. Se envía cuando haya señal.',
  savingPhoto: 'Guardando la foto…',
  notSaved: 'No se pudo guardar la foto. Toma otra.',
} as const;
