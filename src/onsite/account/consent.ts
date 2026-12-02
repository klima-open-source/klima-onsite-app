/**
 * The text a person accepts before her claim is sent, and its version. The
 * server keeps the published versions (`account_consent_versions`) and refuses
 * a claim that does not name the newest one, so the version below must be the
 * day legal publishes this very text. The braces are legal's to fill (the
 * data contact and the policy link): while one is left, the screen offers
 * nothing to accept and the claim is not sent.
 * Draft for legal, `docs/klima-onsite/2026-12-03-acceso-por-cedula.md` §G.
 */
export const CLAIM_CONSENT_VERSION = '2026-12-03';

export const CLAIM_CONSENT_TEXT = `Autorizo a SOLENIUM S.A.S. a tratar mi nombre, mi número de cédula y la empresa y la obra donde trabajo para activar mi cuenta en Klima Onsite, darme acceso a sus funciones y relacionarla con mis reportes y avisos. Mi cédula se guarda de forma que nadie la puede leer; solo sirve para reconocerme. Mi cara sigue solo en este teléfono, como autoricé en la asistencia. Puedo consultar, corregir o pedir que se borren mis datos en {CORREO_DATOS}, eliminar mi cuenta desde la app, y quejarme ante la Superintendencia de Industria y Comercio. Política de tratamiento de datos: {URL_POLITICA}.`;

const PLACEHOLDER = /\{[A-Z][A-Z_]*\}/;

export interface ClaimConsent {
  version: string;
  text: string;
}

export const CLAIM_CONSENT: ClaimConsent = {
  version: CLAIM_CONSENT_VERSION,
  text: CLAIM_CONSENT_TEXT,
};

/** Whether legal has filled the text in: the only text a person may be asked to accept. */
export function consentIsReady(consent: ClaimConsent): boolean {
  return !PLACEHOLDER.test(consent.text);
}
