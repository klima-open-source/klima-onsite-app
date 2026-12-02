/**
 * @jest-environment node
 */
import React from 'react';
import { TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import { AppError } from '~/core/errors';
import { SignInScreen } from '../../../src/onsite/auth/SignInScreen';
import { SCREEN_HEADER_TEST_ID } from '../../../src/ui/ScreenHeader';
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

  it("shows each field's own message under it and sends nothing", async () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'no-es-correo');
    type(fields(renderer).password, 'x');
    press(renderer, 'ENTRAR');
    await flush();
    expect(textsOf(renderer)).toContain('Escribe un correo válido.');
    expect(textsOf(renderer)).not.toContain('Escribe tu contraseña.');

    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, '');
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    press(renderer, 'ENTRAR');
    await flush();
    expect(textsOf(renderer)).toContain('Escribe tu contraseña.');
    expect(textsOf(renderer)).not.toContain('Escribe un correo válido.');
    expect(mockSignIn).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('an empty submit says both things, each right below its field', async () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    press(renderer, 'ENTRAR');
    await flush();

    const order = textsOf(renderer);
    const at = (text: string) => order.indexOf(text);
    expect(at('Correo')).toBeLessThan(at('Escribe un correo válido.'));
    expect(at('Escribe un correo válido.')).toBeLessThan(at('Contraseña'));
    expect(at('Contraseña')).toBeLessThan(at('Escribe tu contraseña.'));
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('a message goes away as soon as its field is edited', async () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    press(renderer, 'ENTRAR');
    await flush();

    type(fields(renderer).email, 'a');
    expect(textsOf(renderer)).not.toContain('Escribe un correo válido.');
    expect(textsOf(renderer)).toContain('Escribe tu contraseña.');
    type(fields(renderer).password, 'x');
    expect(textsOf(renderer)).not.toContain('Escribe tu contraseña.');
  });

  it('the failure of an attempt goes away when either field is edited', async () => {
    mockSignIn.mockRejectedValue(
      new AppError('UNAUTHORIZED', 'Correo o contraseña incorrectos.'),
    );
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'equivocada');
    press(renderer, 'ENTRAR');
    await flush();
    expect(textsOf(renderer)).toContain('Correo o contraseña incorrectos.');

    type(fields(renderer).password, 'equivocad');
    expect(textsOf(renderer)).not.toContain('Correo o contraseña incorrectos.');
  });

  it('a 401 with any server wording still reads as the deck says', async () => {
    mockSignIn.mockRejectedValue(new AppError('UNAUTHORIZED', 'invalid_grant'));
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'x');
    press(renderer, 'ENTRAR');
    await flush();
    expect(textsOf(renderer)).toContain('Correo o contraseña incorrectos.');
    expect(textsOf(renderer)).not.toContain('invalid_grant');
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

  it('Mostrar is not an «expanded» control, and its text has room at the largest font scale', () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    const toggle = findButton(renderer, 'Mostrar');
    expect(toggle.props.accessibilityState ?? {}).not.toHaveProperty(
      'expanded',
    );
    const style = Object.assign(
      {},
      ...[toggle.props.style].flat(Infinity).filter(Boolean),
    );
    // Content-sized with padding: it grows with the text instead of clipping it.
    expect(style.paddingHorizontal).toBeGreaterThanOrEqual(12);
    expect(style.width).toBeUndefined();
    expect(style.flexShrink).toBe(0);
  });

  it('the first field keeps the keyboard flow with the current submit behaviour', () => {
    const renderer = render(<SignInScreen onBack={jest.fn()} />);
    expect(fields(renderer).email.props.submitBehavior).toBe('submit');
    expect(fields(renderer).email.props.blurOnSubmit).toBeUndefined();
  });

  it('the way back is a button of at least 56 dp in the navy header, with «Entrar» as the screen header', () => {
    const onBack = jest.fn();
    const renderer = render(<SignInScreen onBack={onBack} />);
    const header = renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.props.testID === SCREEN_HEADER_TEST_ID,
    );
    const back = header.find(
      node =>
        node.props.accessibilityRole === 'button' &&
        node.props.accessibilityLabel === 'Volver' &&
        typeof node.props.onPress === 'function',
    );
    const style = Object.assign(
      {},
      ...[back.props.style].flat(Infinity).filter(Boolean),
    );
    expect(style.minHeight).toBeGreaterThanOrEqual(56);
    expect(style.minWidth).toBeGreaterThanOrEqual(56);
    expect(
      header.find(
        node =>
          typeof node.type === 'string' &&
          node.props.accessibilityRole === 'header',
      ).props.children,
    ).toBe('Entrar');
    expect(style.minWidth).toBeGreaterThanOrEqual(56);
    press(renderer, 'Volver');
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('tells who asked that the person signed in, only after it worked', async () => {
    const onSignedIn = jest.fn();
    mockSignIn.mockRejectedValueOnce(new AppError('NETWORK'));
    const renderer = render(
      <SignInScreen onBack={jest.fn()} onSignedIn={onSignedIn} />,
    );
    type(fields(renderer).email, 'ana@example.com');
    type(fields(renderer).password, 'secreto');
    press(renderer, 'ENTRAR');
    await flush();
    expect(onSignedIn).not.toHaveBeenCalled();

    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    press(renderer, 'ENTRAR');
    await flush();
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });

  it('reports whether the person is in the middle of the form: focused or with something typed', () => {
    const onEditingChange = jest.fn();
    const renderer = render(
      <SignInScreen onBack={jest.fn()} onEditingChange={onEditingChange} />,
    );
    expect(onEditingChange).toHaveBeenLastCalledWith(false);

    act(() => fields(renderer).email.props.onFocus());
    expect(onEditingChange).toHaveBeenLastCalledWith(true);
    act(() => fields(renderer).email.props.onBlur());
    expect(onEditingChange).toHaveBeenLastCalledWith(false);

    type(fields(renderer).password, 'x');
    expect(onEditingChange).toHaveBeenLastCalledWith(true);
  });

  it('leaving the screen is not editing it any more', () => {
    const onEditingChange = jest.fn();
    const renderer = render(
      <SignInScreen onBack={jest.fn()} onEditingChange={onEditingChange} />,
    );
    type(fields(renderer).email, 'a');
    expect(onEditingChange).toHaveBeenLastCalledWith(true);
    act(() => renderer.unmount());
    expect(onEditingChange).toHaveBeenLastCalledWith(false);
  });

  it('an email that came prefilled is not, by itself, something typed', () => {
    const onEditingChange = jest.fn();
    render(
      <SignInScreen
        initialEmail="ana@example.com"
        onBack={jest.fn()}
        onEditingChange={onEditingChange}
      />,
    );
    expect(onEditingChange).toHaveBeenLastCalledWith(false);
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
