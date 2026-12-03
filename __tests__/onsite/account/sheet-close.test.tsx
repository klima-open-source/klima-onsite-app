/**
 * @jest-environment node
 */
import React from 'react';
import { Modal, TextInput } from 'react-native';
import { act } from 'react-test-renderer';
import { ChangePinSheet } from '../../../src/onsite/account/ChangePinSheet';
import { DeviceSignOutView } from '../../../src/onsite/account/DeviceSignOutSheet';
import type { ChangePinController } from '../../../src/onsite/account/use-change-pin';
import { press, render } from '../../../test-support/screen';

const CONTROLLER: ChangePinController = {
  form: { current: '', next: '', repeat: '' },
  problems: {},
  message: null,
  done: false,
  busy: false,
  set: jest.fn(),
  submit: jest.fn(async () => undefined),
};

/** The scrim: the full-screen pressable behind the card, which a screen reader does not see. */
function scrimOf(r: ReturnType<typeof render>) {
  return r.root.find(
    n =>
      n.props.importantForAccessibility === 'no' &&
      typeof n.props.onPress === 'function',
  );
}

describe('«Cambiar mi PIN» closes whichever way the person tries, with a field focused too', () => {
  function open() {
    const onClose = jest.fn();
    const r = render(
      <ChangePinSheet open onClose={onClose} controller={CONTROLLER} />,
    );
    // The keyboard is up: a field has the focus.
    act(() => r.root.findAllByType(TextInput)[0].props.onFocus?.({}));
    return { r, onClose };
  }

  it('the system back', () => {
    const { r, onClose } = open();
    act(() => r.root.findByType(Modal).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Cancelar', () => {
    const { r, onClose } = open();
    press(r, 'Cancelar');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a tap on the scrim', () => {
    const { r, onClose } = open();
    act(() => scrimOf(r).props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('GUARDAR is not a way out: it saves', () => {
    const { r, onClose } = open();
    press(r, 'GUARDAR');
    expect(CONTROLLER.submit).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('«Salir de esta cuenta» closes by back, the scrim and «No salir»', () => {
  const view = () => {
    const onClose = jest.fn();
    const r = render(
      <DeviceSignOutView
        waiting={2}
        online
        sendingNow={false}
        busy={false}
        onClose={onClose}
        onConfirm={jest.fn()}
        onSendFirst={jest.fn()}
      />,
    );
    return { r, onClose };
  };
  it.each([
    [
      'back',
      (r: ReturnType<typeof render>) =>
        act(() => r.root.findByType(Modal).props.onRequestClose()),
    ],
    [
      'scrim',
      (r: ReturnType<typeof render>) => act(() => scrimOf(r).props.onPress()),
    ],
    ['No salir', (r: ReturnType<typeof render>) => press(r, 'No salir')],
  ])('%s', (_name, close) => {
    const { r, onClose } = view();
    close(r);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('a sheet keeps its message and its action reachable with the keyboard open', () => {
  it('what it says scrolls inside the card (keyboard-aware), and the close control is outside that scroll, always in view', () => {
    const r = render(
      <ChangePinSheet open onClose={jest.fn()} controller={CONTROLLER} />,
    );
    const scroll = r.root.findByType(require('react-native').ScrollView);
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(
      scroll.findAll(n => n.props.accessibilityLabel === 'GUARDAR').length,
    ).toBeGreaterThan(0);
    expect(
      scroll.findAll(n => n.props.accessibilityLabel === 'Cancelar'),
    ).toHaveLength(0);
    expect(
      r.root.findAll(n => n.props.accessibilityLabel === 'Cancelar').length,
    ).toBeGreaterThan(0);
  });

  it('an error that appears scrolls the content to its end: the message and the button are in view, never clamped', () => {
    jest.useFakeTimers();
    const message =
      'Tu PIN está bloqueado. Pídele a tu residente o a la oficina que restablezca tu acceso.';
    let show: (text: string) => void = () => undefined;
    function Host() {
      const [text, setText] = React.useState<string | null>(null);
      show = setText;
      return (
        <ChangePinSheet
          open
          onClose={jest.fn()}
          controller={{ ...CONTROLLER, message: text }}
        />
      );
    }
    const r = render(<Host />);
    const scrollToEnd = jest.fn();
    r.root.findByType(require('react-native').ScrollView).instance.scrollToEnd =
      scrollToEnd;
    act(() => {
      show(message);
    });
    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(scrollToEnd).toHaveBeenCalled();
    const clamped = r.root.findAll(
      n =>
        n.props.numberOfLines !== undefined &&
        JSON.stringify(n.props.children) === JSON.stringify(message),
    );
    expect(clamped).toHaveLength(0);
    jest.useRealTimers();
  });
});
