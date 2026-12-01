/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { FetchError } from 'ofetch';
import {
  signInFailureLine,
  signInProblems,
} from '../../../src/onsite/auth/sign-in';
import { COPIED_TEXTS } from '../../../src/onsite/home/texts';

describe('signInProblems', () => {
  it("names each field's problem in the schema's own words", () => {
    expect(signInProblems({ email: 'no-es-correo', password: 'x' })).toEqual({
      email: 'Escribe un correo válido.',
    });
    expect(signInProblems({ email: '', password: 'x' })).toEqual({
      email: 'Escribe un correo válido.',
    });
    expect(signInProblems({ email: 'ana@example.com', password: '' })).toEqual({
      password: 'Escribe tu contraseña.',
    });
  });

  it('an empty form has both problems at once', () => {
    expect(signInProblems({ email: '', password: '' })).toEqual({
      email: 'Escribe un correo válido.',
      password: 'Escribe tu contraseña.',
    });
  });

  it('a well formed form has no problem, and a typed space around the email is not one', () => {
    expect(
      signInProblems({ email: ' ana@example.com ', password: 'secreto' }),
    ).toEqual({});
  });
});

describe('signInFailureLine', () => {
  it('a wrong password shows «Correo o contraseña incorrectos.»', () => {
    expect(
      signInFailureLine(
        new AppError('UNAUTHORIZED', 'Correo o contraseña incorrectos.'),
      ),
    ).toBe(COPIED_TEXTS.badCredentials);
  });

  it('without signal shows the network message', () => {
    expect(signInFailureLine(new AppError('NETWORK'))).toBe(
      'Sin conexión. Revisa la señal e intenta de nuevo.',
    );
    expect(signInFailureLine(new AppError('NETWORK'))).toBe(
      COPIED_TEXTS.network,
    );
  });

  it('a fetch that never reached the server is the network message too', () => {
    const err = new FetchError('Network request failed');
    expect(signInFailureLine(err)).toBe(COPIED_TEXTS.network);
  });

  it('a 401 from the server shows the deck text, whatever string the server sent', () => {
    expect(
      signInFailureLine(new AppError('UNAUTHORIZED', 'Invalid grant: user 7')),
    ).toBe(COPIED_TEXTS.badCredentials);
  });

  it('a 503 shows the network text, not a raw string', () => {
    const unavailable = new AppError('SERVER_ERROR', 'upstream connect error', {
      context: { method: 'POST', url: '/x', httpStatus: 503 },
    });
    expect(signInFailureLine(unavailable)).toBe(COPIED_TEXTS.network);
  });

  it('anything else is readable and never a raw error', () => {
    expect(signInFailureLine(new Error('boom'))).toBe('boom');
    expect(signInFailureLine('texto suelto')).toBe('texto suelto');
    expect(signInFailureLine(undefined)).toEqual(expect.any(String));
  });
});
