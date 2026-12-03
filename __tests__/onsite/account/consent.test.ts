/**
 * @jest-environment node
 */
import {
  ACCOUNT_CONSENT,
  consentIsReady,
} from '../../../src/onsite/account/consent';

const finished = (text: string) =>
  consentIsReady({ version: '2026-12-03', text });

describe('the authorization is offered only when legal has finished it', () => {
  it('the draft as it is today is NOT ready: when legal fills it in, this expectation changes with the version', () => {
    expect(consentIsReady(ACCOUNT_CONSENT)).toBe(false);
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
