/**
 * The text a person accepts before her account is activated, and its version. The
 * server keeps the published versions (`account_consent_versions`) and refuses
 * an activation that does not name the newest one, so the version below must be the
 * day legal publishes this very text (the server compares the version, not the
 * text) and keeps the SHA-256 of this exact string (`web/docs/operacion.md`, step 5: the row to publish, checked by
 * `__tests__/onsite/account/consent-publication.test.ts`). The owner gave the data contact (info@sole.tech) and the
 * policy site (sole.tech) on 2026-12-03. The gate stays: while anything unfinished (a brace, a bracket, a marker) is
 * left in a text, the screen offers nothing to accept and the activation is not sent.
 * For legal to read in full, `docs/klima-onsite/2026-12-03-acceso-por-cedula.md` §G.
 */
export const ACCOUNT_CONSENT_VERSION = '2026-12-03';

export const ACCOUNT_CONSENT_TEXT = `Autorizo a SOLENIUM S.A.S. a tratar mi nombre, mi cédula, mi cargo y la empresa y la obra donde trabajo para activar mi cuenta en Klima Onsite, darme acceso a sus funciones y relacionarla con mis reportes, fotos y avisos. De mi cédula solo se guardan los últimos cuatro números; el resto se guarda de forma que nadie lo puede leer y solo sirve para reconocerme. Mi cara sigue solo en este teléfono, como autoricé en la asistencia. Los reportes y las fotos que ya envié quedan con mi nombre como registro del trabajo. Puedo consultar, corregir o pedir que se borren mis datos en info@sole.tech, pedir que eliminen mi cuenta desde la app, y quejarme ante la Superintendencia de Industria y Comercio. Política de tratamiento de datos: sole.tech.`;

/** Where «sole.tech» of the text leads, for the screens that can open it (the text itself stays plain). */
export const ACCOUNT_CONSENT_POLICY_URL = 'https://sole.tech';

/**
 * Anything legal has not finished: a brace token in any case ({CORREO}, {correo}), a bracket token ([CORREO]), or a
 * marker left in (TODO, XXX, in capitals: «todo» is a Spanish word). Better to refuse a finished text than to ask a person to accept a draft.
 */
const UNFINISHED = /\{[^}]*\}|\[[^\]]*\]|\bTODO\b|\bX{3,}\b/;

export interface AccountConsent {
  version: string;
  text: string;
  /** Where the text's own link («sole.tech») leads, for the screen that shows it: the text itself stays plain. */
  policyUrl?: string;
}

export const ACCOUNT_CONSENT: AccountConsent = {
  version: ACCOUNT_CONSENT_VERSION,
  text: ACCOUNT_CONSENT_TEXT,
  policyUrl: ACCOUNT_CONSENT_POLICY_URL,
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
