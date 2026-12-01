/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { FetchError } from 'ofetch';
import {
  signInFailureLine,
  signInProblem,
} from '../../../src/onsite/auth/sign-in';
import { COPIED_TEXTS } from '../../../src/onsite/home/texts';

describe('signInProblem', () => {
  it("shows the schema's own messages", () => {
    expect(signInProblem({ email: 'no-es-correo', password: 'x' })).toBe(
      'Escribe un correo válido.',
    );
    expect(signInProblem({ email: '', password: 'x' })).toBe(
      'Escribe un correo válido.',
    );
    expect(signInProblem({ email: 'ana@example.com', password: '' })).toBe(
      'Escribe tu contraseña.',
    );
  });

  it('a well formed form has no problem, and a typed space around the email is not one', () => {
    expect(
      signInProblem({ email: ' ana@example.com ', password: 'secreto' }),
    ).toBeNull();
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

  it('anything else is readable and never a raw error', () => {
    expect(signInFailureLine(new Error('boom'))).toBe('boom');
    expect(signInFailureLine('texto suelto')).toBe('texto suelto');
    expect(signInFailureLine(undefined)).toEqual(expect.any(String));
  });
});
