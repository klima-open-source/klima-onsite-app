/**
 * @jest-environment node
 */
import React from 'react';
import { TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { SignInScreen } from '../../../src/onsite/auth/SignInScreen';
import {
  buttonLabels,
  findButton,
  flush,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

const mockSignIn = jest.fn();
jest.mock('../../../src/onsite/auth/SessionProvider', () => ({
  useSession: () => ({ signIn: mockSignIn }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockSignIn.mockResolvedValue(undefined);
});

function fields(renderer: ReturnType<typeof render>) {
  const inputs = renderer.root.findAllByType(TextInput);
  const [email, password] = inputs;
  return { email, password };
}

function type(input: ReturnType<typeof fields>['email'], value: string): void {
  act(() => input.props.onChangeText(value));
}

describe('SignInScreen', () => {
  it('asks for correo and contraseña with what password managers and the keyboard need', () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    const { email, password } = fields(renderer);

    expect(email.props).toMatchObject({
      accessibilityLabel: 'Correo',
      keyboardType: 'email-address',
      autoCapitalize: 'none',
      autoCorrect: false,
      autoComplete: 'email',
      textContentType: 'emailAddress',
      returnKeyType: 'next',
    });
    expect(password.props).toMatchObject({
      accessibilityLabel: 'Contraseña',
      secureTextEntry: true,
      autoComplete: 'current-password',
      textContentType: 'password',
      returnKeyType: 'go',
    });
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Entrar',
        'Correo',
        'Contraseña',
        '¿Olvidaste tu contraseña? Pídele a tu coordinador que la restablezca.',
      ]),
    );
  });

  it('its primary action is a labelled button and every control is at least 56 dp and 18 sp', () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining(['ENTRAR', 'Mostrar']),
    );
    const { email, password } = fields(renderer);
    for (const input of [email, password]) {
      const style = Object.assign(
        {},
        ...[input.props.style].flat(Infinity).filter(Boolean),
      );
      expect(style.minHeight).toBeGreaterThanOrEqual(56);
      expect(style.fontSize).toBeGreaterThanOrEqual(18);
    }
  });

  it('prefills the email of the session that ended', () => {
    const renderer = render(
      <SignInScreen initialEmail="ana@example.com" onBack={jest.fn()} />,
    );
    expect(fields(renderer).email.props.value).toBe('ana@example.com');
  });

  it("shows the schema's own messages and sends nothing", async () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'no-es-correo');
    type(fields(renderer).password, 'x');
    press(renderer, 'ENTRAR');
    await flush();
    expect(textsOf(renderer)).toContain('Escribe un correo válido.');

    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, '');
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    press(renderer, 'ENTRAR');
    await flush();
    expect(textsOf(renderer)).toContain('Escribe tu contraseña.');
    expect(mockSignIn).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('a wrong password shows «Correo o contraseña incorrectos.» and keeps what was typed', async () => {
    mockSignIn.mockRejectedValue(
      new AppError('UNAUTHORIZED', 'Correo o contraseña incorrectos.'),
    );
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, ' ana@example.com ');
    type(fields(renderer).password, 'equivocada');
    press(renderer, 'ENTRAR');
    await flush();

    expect(mockSignIn).toHaveBeenCalledWith('ana@example.com', 'equivocada');
    expect(textsOf(renderer)).toContain('Correo o contraseña incorrectos.');
    expect(fields(renderer).email.props.value).toBe(' ana@example.com ');
    expect(fields(renderer).password.props.value).toBe('equivocada');
  });

  it('without signal shows the network message', async () => {
    mockSignIn.mockRejectedValue(new AppError('NETWORK'));
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'secreto');
    press(renderer, 'ENTRAR');
    await flush();

    expect(textsOf(renderer)).toContain(
      'Sin conexión. Revisa la señal e intenta de nuevo.',
    );
  });

  it('drops the password once the sign-in succeeds', async () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'secreto');
    press(renderer, 'ENTRAR');
    await flush();

    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(fields(renderer).password.props.value).toBe('');
    expect(JSON.stringify(renderer.toJSON())).not.toContain('secreto');
  });

  it('sends once while the attempt is in flight, however many times it is asked', async () => {
    let finish: () => void = () => undefined;
    mockSignIn.mockReturnValue(
      new Promise<void>(resolve => {
        finish = resolve;
      }),
    );
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'secreto');
    press(renderer, 'ENTRAR');
    act(() => {
      fields(renderer).password.props.onSubmitEditing();
    });
    act(() => {
      fields(renderer).password.props.onSubmitEditing();
    });
    expect(mockSignIn).toHaveBeenCalledTimes(1);
    expect(
      findButton(renderer, 'ENTRAR').props.accessibilityState,
    ).toMatchObject({
      busy: true,
    });

    finish();
    await flush();
  });

  it('Mostrar and Ocultar toggle the password and say which it is', () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    press(renderer, 'Mostrar');
    expect(fields(renderer).password.props.secureTextEntry).toBe(false);
    expect(buttonLabels(renderer)).toContain('Ocultar');
    press(renderer, 'Ocultar');
    expect(fields(renderer).password.props.secureTextEntry).toBe(true);
  });

  it('the way back is a button', () => {
    const onBack = jest.fn();
    const renderer = render(<SignInScreen onBack={onBack} />);
    press(renderer, 'Volver');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a result that arrives after the screen closed changes nothing', async () => {
    let fail: (err: Error) => void = () => undefined;
    mockSignIn.mockReturnValue(
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
    );
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'secreto');
    press(renderer, 'ENTRAR');
    act(() => renderer.unmount());
    fail(new AppError('NETWORK'));
    await expect(flush()).resolves.toBeUndefined();
  });
});
