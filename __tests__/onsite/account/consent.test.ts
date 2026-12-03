/**
 * @jest-environment node
 */
import {
  ACCOUNT_CONSENT,
  consentIsReady,
  consentMissingValues,
} from '../../../src/onsite/account/consent';

const finished = (text: string) =>
  consentIsReady({ version: '2026-12-03', text });

describe('the authorization is offered only when legal has finished it', () => {
  // A text still to be filled in, as a fixture: the gate logic is the same whatever the real text says.
  const WITH_PLACEHOLDERS = {
    version: '2026-12-03',
    text: 'Puedo escribir a {CORREO_DATOS} y leer {URL_POLITICA}.',
  };

  it('a text that still has its placeholders is NOT ready, and says which are missing', () => {
    expect(consentIsReady(WITH_PLACEHOLDERS)).toBe(false);
    expect(consentMissingValues(WITH_PLACEHOLDERS)).toEqual([
      '{CORREO_DATOS}',
      '{URL_POLITICA}',
    ]);
  });

  it('the text the app carries is complete: the owner gave the contact and the policy site, and nothing is left to fill', () => {
    expect(consentIsReady(ACCOUNT_CONSENT)).toBe(true);
    expect(consentMissingValues(ACCOUNT_CONSENT)).toEqual([]);
    expect(ACCOUNT_CONSENT.text).toContain('info@sole.tech');
    expect(ACCOUNT_CONSENT.text).toContain('sole.tech.');
    expect(ACCOUNT_CONSENT.policyUrl).toBe('https://sole.tech');
  });

  it.each([
    'escríbenos a {CORREO_DATOS}',
    'escríbenos a {correo}',
    'escríbenos a {Correo Datos}',
    'escríbenos a {}',
    'escríbenos a [CORREO]',
    'escríbenos a [correo de datos]',
    'escríbenos a TODO',
    'escríbenos a todo@',
    'escríbenos a XXX',
  ])('refuses «%s»', text => {
    // «todo@» is not a marker: only the capitals are.
    expect(finished(text)).toBe(text === 'escríbenos a todo@');
  });

  it('accepts a text with nothing left to fill', () => {
    expect(
      finished(
        'Autorizo el uso de mis datos. Escríbenos a persona@example.com o lee https://solenium.co/politica. Todo queda en regla.',
      ),
    ).toBe(true);
  });
});

describe('what is still missing is named, never invented', () => {
  it('lists nothing for a text with nothing to fill', () => {
    expect(
      consentMissingValues({ version: 'v', text: 'persona@example.com' }),
    ).toEqual([]);
  });

  it('is complete exactly when nothing is missing', () => {
    expect(consentIsReady(ACCOUNT_CONSENT)).toBe(
      consentMissingValues(ACCOUNT_CONSENT).length === 0,
    );
  });
});

// The release gate. Today the text is not complete and «Primera vez» stays closed on purpose. A release that must open it
// runs this suite with KLIMA_REQUIRE_CONSENT=1 (an explicit step of the release, not a default): it then fails until
// legal's values are in `consent.ts`, and says which.
(process.env.KLIMA_REQUIRE_CONSENT === '1' ? describe : describe.skip)(
  'release: the authorization text is complete',
  () => {
    it('has the data contact and the policy link filled in', () => {
      const missing = consentMissingValues(ACCOUNT_CONSENT);
      if (missing.length > 0) {
        throw new Error(
          `The authorization text cannot be enabled: legal has not given ${missing.join(
            ' and ',
          )}. Fill them in src/onsite/account/consent.ts and publish the version in account_consent_versions.`,
        );
      }
      expect(missing).toEqual([]);
    });
  },
);
