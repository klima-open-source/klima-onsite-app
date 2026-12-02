/**
 * Texts of the captures: the recorder and the camera of a report. Those copied
 * from Klima are verbatim (`texts-parity.test.ts` compares each with its
 * source in `web/`); the others are PROPUESTOS for the owner to approve. The
 * lines shared with the web screen (photos full, a capture the phone could not
 * keep) are imported from the shared domain, never copied.
 */

/** Copied exact from Klima. */
export const CAPTURE_COPIED_TEXTS = {
  /** `web/app/features/reports/report-screen.ts`: a recording too short to hold anything said. */
  nothingRecorded: 'No se grabó. Toca AUDIO y habla.',
  /** `web/app/features/reports/media.ts` (`captureProblem`): a recording that left no bytes. */
  audioEmpty: 'El audio salió vacío. Graba otra vez.',
  /** `web/app/features/reports/report-screen.ts`: the microphone did not open. */
  microphoneFailed: 'No se pudo abrir el micrófono. Toca AUDIO otra vez.',
  /** `web/app/composables/useVoiceReport.ts`: a photo the phone could not shrink. */
  photoFailed: 'No se pudo procesar la foto. Toma otra.',
  /** `web/app/features/reports/report-screen.ts`: why the screen cannot be left. */
  waitForPhoto: 'Espera a que se guarde la foto antes de salir.',
  /** `web/app/features/reports/components/PhotoButton.vue`: the count, read aloud. */
  photoSaved: 'foto guardada',
  photosSaved: 'fotos guardadas',
} as const;

/** PROPUESTOS (UX §4.5, §4.11, §8.2). */
export const CAPTURE_TEXTS = {
  /** UX §4.11 and spec §5.1. */
  microphoneDenied:
    'Sin permiso para el micrófono: abre Ajustes → Klima Onsite → Micrófono y actívalo.',
  /** A recording whose native stop never answered, still growing on disk. */
  stillWriting:
    'El teléfono todavía está terminando de guardar este audio. Toca «Reintentar» en un momento.',
  /** A pending capture whose temporary file is gone, with nothing kept. */
  captureGone:
    'Esta captura ya no está en el teléfono: descártala y vuelve a grabar o a tomar la foto.',
  /** AUDIO tapped while the last recording is still being saved. */
  stillSaving:
    'Todavía se está guardando el audio anterior. Toca AUDIO otra vez en un momento.',
  /** Said before recording, so nothing said is lost to a full phone. */
  noSpaceToRecord:
    'El teléfono no tiene espacio para grabar. Libera espacio (fotos o videos viejos) y toca AUDIO otra vez.',
  /** UX §4.11 and §8.2. */
  cameraDenied:
    'Sin permiso para la cámara: abre Ajustes → Klima Onsite → Cámara y actívalo.',
  /** UX §8.2: the camera's way back. */
  cancel: 'Cancelar',
  shutter: 'Tomar foto',
  openingCamera: 'Abriendo la cámara…',
  savingPhoto: 'Guardando la foto…',
  noCamera: 'Este teléfono no tiene una cámara trasera disponible.',
  cameraInUse:
    'Otra pantalla está usando la cámara. Toca «Cancelar» y vuelve a intentar.',
  cameraFailed:
    'No se pudo abrir la cámara. Toca «Cancelar» y vuelve a intentar.',
  noSpaceForPhoto:
    'El teléfono no tiene espacio para la foto. Libera espacio (fotos o videos viejos) y toma otra.',
  photoNotTaken: 'No se pudo tomar la foto. Toma otra.',
} as const;
