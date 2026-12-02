/**
 * «Antes de empezar», the prominent disclosure of the farm-entry record: the
 * text the review proposed from the owner's approved words (R.6.4 and «Qué
 * registra la app»), verbatim. It says that the app uses the location, also
 * with the app closed, what for (reminders, hours, the safety of the
 * installations) and what it does not do. «Lo ves en Mi registro.» comes back
 * at the end of the second card only when that screen exists in the build.
 *
 * The owner's rule for every text a person may read about the record: never
 * the night, alerts, thefts, monitoring or tracking, nor what makes anything
 * be looked at (`presence-texts.test.ts` checks it).
 */

/** The first card's body when the build records with the app closed (Android with geofences). */
const ARRIVAL_WITH_APP_CLOSED =
  'Usa la ubicación del teléfono, también con la app cerrada o sin usarla, para anotar cuándo entras y sales de las minigranjas de la empresa. Así te recuerda marcar y tus horas quedan bien contadas.';

/** The same, for a build that records only while the app is in use (iOS today; Android without the background build). */
const ARRIVAL_WHILE_IN_USE =
  'Usa la ubicación del teléfono, mientras usas la app, para anotar cuándo entras y sales de las minigranjas de la empresa. Así te recuerda marcar y tus horas quedan bien contadas.';

export const PRESENCE_INTRO_TEXTS = {
  title: 'Antes de empezar',
  arrivalTitle: 'La app sabe cuándo llegas a una minigranja',
  arrivalBody: (withAppClosed: boolean): string =>
    withAppClosed ? ARRIVAL_WITH_APP_CLOSED : ARRIVAL_WHILE_IN_USE,
  recordTitle: 'Queda tu registro de ingreso',
  recordBody:
    'Qué minigranja y a qué hora. También sirve para la seguridad de las instalaciones.',
  notFollowTitle: 'No te sigue',
  notFollowBody:
    'Lejos de las minigranjas no se anota nada, y tu ubicación no sale del teléfono.',
  continue: 'ENTENDIDO, CONTINUAR',
  notNow: 'Ahora no',
  /** Android 11+, just before the settings page where «all the time» is chosen. */
  backgroundLine:
    'En la pantalla que sigue, elige "Permitir todo el tiempo" para que funcione aunque la app esté cerrada.',
  backgroundContinue: 'CONTINUAR',
} as const;

/** The row of «Qué registra la app» where the person turns the record on or off. */
export const PRESENCE_CHOICE_TEXTS = {
  label: 'Registro de ingreso a las minigranjas',
  on: 'Activado. Toca para apagarlo.',
  /** Said yes, but the phone no longer lets the app read the location. */
  onWithoutLocation:
    'Activado, sin permiso de ubicación. Puedes darlo en los ajustes del teléfono.',
  openSettings: 'Abrir ajustes',
  off: 'Apagado. Toca para activarlo.',
} as const;
