/**
 * The text a person accepts before her account is activated, and its version. The
 * server keeps the published versions (`account_consent_versions`) and refuses
 * an activation that does not name the newest one, so the version below must be the
 * day legal publishes this very text (the server compares the version, not the
 * text). The braces are legal's to fill (the data contact and the policy
 * link): while anything unfinished is left, the screen offers nothing to accept
 * and the activation is not sent.
 * Draft for legal, `docs/klima-onsite/2026-12-03-acceso-por-cedula.md` §G.
 */
export const ACCOUNT_CONSENT_VERSION = '2026-12-03';

export const ACCOUNT_CONSENT_TEXT = `Autorizo a SOLENIUM S.A.S. a tratar mi nombre, mi número de cédula y la empresa y la obra donde trabajo para activar mi cuenta en Klima Onsite, darme acceso a sus funciones y relacionarla con mis reportes y avisos. Mi cédula se guarda de forma que nadie la puede leer; solo sirve para reconocerme. Mi cara sigue solo en este teléfono, como autoricé en la asistencia. Puedo consultar, corregir o pedir que se borren mis datos en {CORREO_DATOS}, eliminar mi cuenta desde la app, y quejarme ante la Superintendencia de Industria y Comercio. Política de tratamiento de datos: {URL_POLITICA}.`;

/**
 * Anything legal has not finished: a brace token in any case ({CORREO}, {correo}), a bracket token ([CORREO]), or a
 * marker left in (TODO, XXX, in capitals: «todo» is a Spanish word). Better to refuse a finished text than to ask a person to accept a draft.
 */
const UNFINISHED = /\{[^}]*\}|\[[^\]]*\]|\bTODO\b|\bX{3,}\b/;

export interface AccountConsent {
  version: string;
  text: string;
}

export const ACCOUNT_CONSENT: AccountConsent = {
  version: ACCOUNT_CONSENT_VERSION,
  text: ACCOUNT_CONSENT_TEXT,
};

/** What of the text is still to be filled in, as written in it (`{CORREO_DATOS}`, `{URL_POLITICA}`, …). */
export function consentMissingValues(consent: AccountConsent): string[] {
  const found = consent.text.match(new RegExp(UNFINISHED.source, 'g'));
  return found ? [...new Set(found)] : [];
}

/**
 * «Consent text complete»: whether legal has filled the text in. The ONLY gate on offering the authorization: until
 * it holds, «Primera vez» says «Se abre pronto» and nothing is sent. Nothing here invents the missing values.
 */
export function consentIsReady(consent: AccountConsent): boolean {
  return consentMissingValues(consent).length === 0;
}
