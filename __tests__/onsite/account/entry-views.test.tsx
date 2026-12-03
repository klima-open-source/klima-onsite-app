/**
 * @jest-environment node
 */
import React from 'react';
import { TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import type { ReactTestInstance } from 'react-test-renderer';
import { EntryFailure } from '../../../src/onsite/auth/entry-failure';
import {
  EntryStage,
  EMPTY_ENTRY_FORM,
} from '../../../src/onsite/account/entry-form';
import type { EntryController } from '../../../src/onsite/account/use-cedula-entry';
import {
  FirstTimeView,
  LoginView,
} from '../../../src/onsite/account/EntryView';
import { JORNADA_TYPE, TextRole } from '../../../src/ui/tokens';
import {
  buttonLabels,
  hasButton,
  press,
  render,
  textsOf,
} from '../../../test-support/screen';

const PROFILE = {
  personaId: 7,
  name: 'Juan Pérez',
  cedulaLast4: '7890',
  markedToday: true,
};

function controller(patch: Partial<EntryController> = {}): EntryController {
  return {
    stage: EntryStage.FORM,
    profile: PROFILE,
    cedulaEditable: false,
    consentNeeded: false,
    consent: { version: '2026-12-03', text: 'Texto de la autorización.' },
    form: EMPTY_ENTRY_FORM,
    problems: {},
    notice: null,
    busy: false,
    waiting: false,
    resetRequired: false,
    setCedula: jest.fn(),
    setKey: jest.fn(),
    setPin: jest.fn(),
    setPinRepeat: jest.fn(),
    setConsent: jest.fn(),
    submit: jest.fn(async () => undefined),
    reload: jest.fn(),
    ...patch,
  };
}

type Handlers = Partial<
  Record<'onBack' | 'onOpenAttendance' | 'onOffice' | 'onFirstTime', jest.Mock>
>;

function login(
  c: EntryController,
  h: Handlers = {},
  ended: string | null = null,
) {
  return render(
    <LoginView
      controller={c}
      ended={ended}
      onFirstTime={h.onFirstTime ?? jest.fn()}
      onBack={h.onBack ?? jest.fn()}
      onOpenAttendance={h.onOpenAttendance ?? jest.fn()}
      onOffice={h.onOffice ?? jest.fn()}
    />,
  );
}
function first(c: EntryController, h: Handlers = {}) {
  return render(
    <FirstTimeView
      controller={{ ...c, consentNeeded: true }}
      onBack={h.onBack ?? jest.fn()}
      onOpenAttendance={h.onOpenAttendance ?? jest.fn()}
      onOffice={h.onOffice ?? jest.fn()}
    />,
  );
}
const inputs = (r: ReturnType<typeof render>) =>
  r.root.findAllByType(TextInput);
const field = (r: ReturnType<typeof render>, label: string) =>
  inputs(r).find(input => input.props.accessibilityLabel === label)!;
const flat = (style: unknown): Record<string, number | string> =>
  Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

describe('«Entrar a reportar»', () => {
  it('shows the cédula of the profile read-only and masked, and asks for the PIN, masked, on the numeric keypad', () => {
    const r = login(controller());
    expect(textsOf(r)).toEqual(
      expect.arrayContaining([
        'Entrar a reportar',
        'Juan Pérez',
        'Cédula terminada en 7890',
      ]),
    );
    expect(textsOf(r).join(' ')).not.toMatch(/\d{6,}/);
    expect(inputs(r)).toHaveLength(1);
    expect(field(r, 'PIN').props).toMatchObject({
      keyboardType: 'number-pad',
      secureTextEntry: true,
      maxLength: 8,
      autoComplete: 'off',
    });
  });

  it('«Mostrar» shows the PIN and «Ocultar» masks it again', () => {
    const r = login(controller());
    press(r, 'Mostrar PIN');
    expect(field(r, 'PIN').props.secureTextEntry).toBe(false);
    press(r, 'Ocultar PIN');
    expect(field(r, 'PIN').props.secureTextEntry).toBe(true);
  });

  it('a profile with no readable cédula gets a field for it, numeric, not masked', () => {
    const r = login(
      controller({
        cedulaEditable: true,
        profile: { ...PROFILE, cedulaLast4: null },
      }),
    );
    expect(inputs(r)).toHaveLength(2);
    expect(field(r, 'Cédula').props).toMatchObject({
      keyboardType: 'number-pad',
    });
    expect(field(r, 'Cédula').props.secureTextEntry).toBe(false);
  });

  it('ENTRAR sends; the links go to the first time, to «Olvidé mi PIN» (which explains) and to the office', () => {
    const c = controller();
    const h = { onFirstTime: jest.fn(), onOffice: jest.fn() };
    const r = login(c, h);
    press(r, 'ENTRAR');
    expect(c.submit).toHaveBeenCalledTimes(1);
    press(r, 'Primera vez: tengo una clave temporal');
    expect(h.onFirstTime).toHaveBeenCalledTimes(1);
    press(r, 'Soy de la oficina');
    expect(h.onOffice).toHaveBeenCalledTimes(1);
    press(r, 'Olvidé mi PIN');
    expect(textsOf(r)).toContain(
      'Pídele a tu residente o a la oficina que restablezca tu acceso. Te darán una clave temporal de 8 números.',
    );
  });

  it('says what is missing under the field, and what the last try said', () => {
    const r = login(
      controller({
        problems: { pin: 'Escribe tu PIN.' },
        notice: { failure: EntryFailure.LOCKED, minutes: 15 },
      }),
    );
    expect(textsOf(r)).toEqual(
      expect.arrayContaining([
        'Escribe tu PIN.',
        'Este teléfono se bloqueó un rato por demasiados intentos. Intenta de nuevo en 15 min.',
        'Es solo este teléfono: tu acceso sigue igual.',
      ]),
    );
  });

  it('wrong credentials: one sentence, no count, not which part', () => {
    const r = login(
      controller({
        notice: { failure: EntryFailure.CREDENTIALS, minutes: null },
      }),
    );
    const text = textsOf(r).join(' ');
    expect(text).toContain('La cédula o el PIN no son correctos.');
    expect(text).not.toMatch(/\b\d+ intentos?\b/);
  });

  it('a replaced or retired account says so above the form, with ENTRAR again', () => {
    const r = login(
      controller(),
      {},
      'Entraste en otro teléfono. Este ya no tiene acceso.',
    );
    expect(textsOf(r)).toContain(
      'Entraste en otro teléfono. Este ya no tiene acceso.',
    );
    expect(hasButton(r, 'ENTRAR')).toBe(true);
  });

  it('when the server says the authorization changed, it is here to accept, with its version', () => {
    const c = controller({ consentNeeded: true });
    const r = login(c);
    act(() =>
      r.root
        .find(
          n =>
            n.props.accessibilityRole === 'checkbox' &&
            typeof n.props.onPress === 'function',
        )
        .props.onPress(),
    );
    expect(c.setConsent).toHaveBeenCalledWith(true);
    press(r, 'Leer la autorización');
    expect(textsOf(r)).toEqual(
      expect.arrayContaining([
        'Texto de la autorización.',
        'Versión 2026-12-03',
      ]),
    );
  });

  it.each([
    [
      EntryStage.NEEDS_MARK,
      'Marca tu entrada primero',
      'MARCA TU ENTRADA PRIMERO',
    ],
    [EntryStage.NO_PROFILE, 'Primero tu asistencia', 'MARCAR ASISTENCIA'],
    [EntryStage.UNAVAILABLE, 'Se abre pronto', 'MARCAR ASISTENCIA'],
  ])(
    'with nothing to enter with yet (%s) it says why, and the one thing to do is attendance',
    (stage, title, action) => {
      const onOpenAttendance = jest.fn();
      const r = login(
        controller({
          stage,
          profile: stage === EntryStage.NO_PROFILE ? null : PROFILE,
        }),
        { onOpenAttendance },
      );
      expect(textsOf(r)).toContain(title);
      expect(hasButton(r, 'ENTRAR')).toBe(false);
      press(r, action);
      expect(onOpenAttendance).toHaveBeenCalledTimes(1);
      expect(hasButton(r, 'Soy de la oficina')).toBe(true);
    },
  );

  it('every control is at least 56 dp and no text is under 18 sp', () => {
    const r = login(controller({ cedulaEditable: true }));
    for (const input of inputs(r)) {
      expect(flat(input.props.style).minHeight).toBeGreaterThanOrEqual(56);
      expect(flat(input.props.style).fontSize).toBeGreaterThanOrEqual(18);
    }
    for (const role of Object.values(TextRole))
      expect(JORNADA_TYPE[role].fontSize).toBeGreaterThanOrEqual(18);
  });
});

describe('«Primera vez»', () => {
  it('asks the cédula (read-only), the temporary key, the PIN twice — all numeric, the PINs masked — the authorization, and ACTIVAR', () => {
    const c = controller();
    const r = first(c);
    expect(textsOf(r)).toEqual(
      expect.arrayContaining([
        'Primera vez',
        'Cédula terminada en 7890',
        'Elige tu PIN',
      ]),
    );
    for (const label of [
      'Clave temporal (8 números)',
      'PIN',
      'Repite tu PIN',
    ]) {
      expect(field(r, label).props.keyboardType).toBe('number-pad');
    }
    expect(field(r, 'Clave temporal (8 números)').props.secureTextEntry).toBe(
      false,
    );
    expect(field(r, 'PIN').props.secureTextEntry).toBe(true);
    expect(field(r, 'Repite tu PIN').props.secureTextEntry).toBe(true);
    expect(buttonLabels(r)).toEqual(expect.arrayContaining(['ACTIVAR']));
    press(r, 'ACTIVAR');
    expect(c.submit).toHaveBeenCalledTimes(1);
  });

  it('while the authorization is unfinished nothing can be accepted and the screen says it opens soon', () => {
    const r = first(controller({ stage: EntryStage.UNAVAILABLE }));
    expect(textsOf(r)).toContain('Se abre pronto');
    expect(hasButton(r, 'ACTIVAR')).toBe(false);
  });

  it('a PIN the server finds too easy is said in its words', () => {
    const r = first(
      controller({ notice: { failure: EntryFailure.WEAK_PIN, minutes: null } }),
    );
    expect(textsOf(r)).toContain('Elige un PIN menos fácil de adivinar');
  });

  it('no signal says the first entry needs it and that afterwards nothing does', () => {
    const r = first(
      controller({ notice: { failure: EntryFailure.OFFLINE, minutes: null } }),
    );
    expect(textsOf(r)).toContain(
      'Sin señal. Para entrar la primera vez la necesitas; después todo funciona sin ella.',
    );
  });
});

describe('a wait and a closed access', () => {
  const waiting = {
    waiting: true,
    notice: { failure: EntryFailure.LOCKED, minutes: 9 },
  };
  const closed = {
    resetRequired: true,
    notice: { failure: EntryFailure.RESET_REQUIRED, minutes: null },
  };
  const stateOf = (r: ReturnType<typeof render>, label: string) =>
    r.root.find(
      n =>
        n.props.accessibilityRole === 'button' &&
        typeof n.props.onPress === 'function' &&
        String(n.props.accessibilityLabel).startsWith(label),
    ).props.accessibilityState;

  it('this phone locked: ENTRAR and ACTIVAR are disabled, press nothing, and the minutes are in the message', () => {
    const c = controller(waiting);
    const r = login(c);
    expect(stateOf(r, 'ENTRAR').disabled).toBe(true);
    press(r, 'ENTRAR');
    expect(c.submit).not.toHaveBeenCalled();
    expect(textsOf(r).join(' ')).toContain('Intenta de nuevo en 9 min.');
    const f = controller(waiting);
    const r2 = first(f);
    expect(stateOf(r2, 'ACTIVAR').disabled).toBe(true);
    press(r2, 'ACTIVAR');
    expect(f.submit).not.toHaveBeenCalled();
  });

  it('a closed access: there is no primary button at all, and the way to the office and the other links stay', () => {
    const r = login(controller(closed));
    expect(hasButton(r, 'ENTRAR')).toBe(false);
    expect(textsOf(r).join(' ')).toContain('Acceso bloqueado.');
    expect(hasButton(r, 'Primera vez: tengo una clave temporal')).toBe(true);
    expect(hasButton(r, 'Soy de la oficina')).toBe(true);
    const r2 = first(controller(closed));
    expect(hasButton(r2, 'ACTIVAR')).toBe(false);
    expect(hasButton(r2, 'Soy de la oficina')).toBe(true);
  });

  it('a notice that appears scrolls so the whole notice is read and the primary action is in view when both fit (keyboard open, short phone)', () => {
    jest.useFakeTimers();
    const r = first(
      controller({
        notice: { failure: EntryFailure.CREDENTIALS, minutes: null },
      }),
    );
    const scroll = r.root.findByType(require('react-native').ScrollView);
    const scrollTo = jest.fn();
    scroll.instance.scrollTo = scrollTo;
    // A 250 dp viewport (360×640 with the keyboard up); the action ends at 560, the notice starts at 400.
    act(() =>
      scroll.props.onLayout({ nativeEvent: { layout: { height: 250 } } }),
    );
    const layoutOf = (node: ReactTestInstance, y: number, height = 0) =>
      act(() =>
        node.props.onLayout({ nativeEvent: { layout: { y, height } } }),
      );
    const action = r.root
      .findAll(
        n =>
          typeof n.props.onLayout === 'function' &&
          n.findAll(c => c.props.accessibilityLabel === 'ACTIVAR').length > 0,
      )
      .pop() as ReactTestInstance;
    layoutOf(action, 500, 60);
    const holder = r.root
      .findAll(
        n =>
          typeof n.props.onLayout === 'function' &&
          n.findAll(c => c.props.accessibilityLiveRegion === 'assertive')
            .length > 0,
      )
      .pop() as ReactTestInstance;
    layoutOf(holder, 400);
    act(() => {
      jest.runOnlyPendingTimers();
    });
    // 560 - 250 + 16 = 326: the action's bottom is in view and the notice (from 400) is whole above it.
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 326, animated: true });
    expect(
      r.root.findAll(n => n.props.accessibilityLiveRegion === 'assertive'),
    ).not.toHaveLength(0);
    jest.useRealTimers();
  });

  it('when the notice and the action cannot both fit, the notice comes first (the action is one scroll away); the numbers', () => {
    const {
      revealNotice,
      revealField,
    } = require('../../../src/onsite/account/EntryView');
    expect(revealNotice({ notice: 400, action: 560, viewport: 250 })).toBe(326);
    expect(revealNotice({ notice: 100, action: 600, viewport: 250 })).toBe(84);
    expect(revealNotice({ notice: 100, action: null, viewport: 250 })).toBe(84);
    expect(revealNotice({ notice: 10, action: 600, viewport: 0 })).toBe(0);
    expect(revealField(300)).toBe(284);
    expect(revealField(5)).toBe(0);
  });

  it('a notice is brought into view once: a layout that only moves does not pull the screen back', () => {
    jest.useFakeTimers();
    const r = first(
      controller({
        notice: { failure: EntryFailure.CREDENTIALS, minutes: null },
      }),
    );
    const scroll = r.root.findByType(require('react-native').ScrollView);
    const scrollTo = jest.fn();
    scroll.instance.scrollTo = scrollTo;
    const holder = r.root
      .findAll(
        n =>
          typeof n.props.onLayout === 'function' &&
          n.findAll(c => c.props.accessibilityLiveRegion === 'assertive')
            .length > 0,
      )
      .pop() as ReactTestInstance;
    act(() => holder.props.onLayout({ nativeEvent: { layout: { y: 400 } } }));
    act(() => holder.props.onLayout({ nativeEvent: { layout: { y: 460 } } }));
    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('a field that takes the focus is brought into view', () => {
    const r = first(controller());
    const scroll = r.root.findByType(require('react-native').ScrollView);
    const scrollTo = jest.fn();
    scroll.instance.scrollTo = scrollTo;
    const key = r.root.find(
      n =>
        n.props.accessibilityLabel === 'Clave temporal (8 números)' &&
        typeof n.props.onFocus === 'function',
    );
    act(() => key.props.onFocus());
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('every digits field keeps a numeric keypad, shown or masked (inputMode as well as keyboardType)', () => {
    const r = login(controller());
    const pin = field(r, 'PIN');
    expect(pin.props.inputMode).toBe('numeric');
    expect(pin.props.keyboardType).toBe('number-pad');
    press(r, 'Mostrar PIN');
    expect(field(r, 'PIN').props.secureTextEntry).toBe(false);
    expect(field(r, 'PIN').props.inputMode).toBe('numeric');
    expect(field(r, 'PIN').props.keyboardType).toBe('number-pad');
  });
});

describe('the policy link of the authorization', () => {
  it('the text says «sole.tech» as plain text, and a button of the same words opens https://sole.tech', () => {
    const { ACCOUNT_CONSENT } = require('../../../src/onsite/account/consent');
    const open = jest
      .spyOn(require('react-native').Linking, 'openURL')
      .mockResolvedValue(true);
    const r = first(controller({ consent: ACCOUNT_CONSENT }));
    press(r, 'Leer la autorización');
    expect(textsOf(r).join(' ')).toContain('info@sole.tech');
    expect(textsOf(r).join(' ')).toContain(
      'Política de tratamiento de datos: sole.tech.',
    );
    press(r, 'sole.tech');
    expect(open).toHaveBeenCalledWith('https://sole.tech');
    open.mockRestore();
  });

  it('a text with no policy link offers no button', () => {
    const r = first(
      controller({ consent: { version: 'v', text: 'Autorizo.' } }),
    );
    press(r, 'Leer la autorización');
    expect(hasButton(r, 'sole.tech')).toBe(false);
  });
});
