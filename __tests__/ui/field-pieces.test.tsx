/**
 * @jest-environment node
 */
import React from 'react';
import { Modal } from 'react-native';
import { act } from 'react-test-renderer';
import { MenuRow, MenuRowRole } from '../../src/ui/MenuRow';
import { Sheet } from '../../src/ui/Sheet';
import { JORNADA_COLORS } from '../../src/ui/tokens';
import { BandTone, StatusBand } from '../../src/ui/StatusBand';
import {
  buttonLabels,
  findButton,
  press,
  render,
  textsOf,
} from '../../test-support/screen';

function style(node: { props: { style?: unknown } }): Record<string, unknown> {
  const resolved =
    typeof node.props.style === 'function'
      ? (node.props.style as (s: { pressed: boolean }) => unknown)({
          pressed: false,
        })
      : node.props.style;
  return Object.assign({}, ...[resolved].flat(Infinity).filter(Boolean));
}

describe('MenuRow', () => {
  it('is a button with its label, detail and badge spoken together, at least 56 dp tall', () => {
    const onPress = jest.fn();
    const renderer = render(
      <MenuRow
        icon="message-square"
        label="Avisos de la oficina"
        detail="Abrir en el navegador"
        badge={2}
        role={MenuRowRole.BUTTON}
        onPress={onPress}
      />,
    );
    const button = findButton(renderer, 'Avisos de la oficina');
    expect(button.props.accessibilityLabel).toBe(
      'Avisos de la oficina. Abrir en el navegador. 2',
    );
    expect(style(button).minHeight).toBeGreaterThanOrEqual(56);
    press(renderer, 'Avisos de la oficina');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('a switch says its state to a screen reader and not only by its icon', () => {
    const renderer = render(
      <MenuRow
        icon="bell"
        label="Recordarme el reporte"
        role={MenuRowRole.SWITCH}
        checked
        onPress={jest.fn()}
      />,
    );
    const row = renderer.root.find(
      node =>
        node.props.accessibilityRole === 'switch' &&
        typeof node.props.onPress === 'function',
    );
    expect(row.props.accessibilityState).toMatchObject({ checked: true });
  });

  it('a disabled row refuses presses and says so', () => {
    const onPress = jest.fn();
    const renderer = render(
      <MenuRow
        icon="log-out"
        label="Cerrar sesión"
        role={MenuRowRole.BUTTON}
        disabled
        onPress={onPress}
      />,
    );
    const row = findButton(renderer, 'Cerrar sesión');
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    expect(row.props.disabled).toBe(true);
  });

  it('its own action is a separate 56 dp button', () => {
    const action = jest.fn();
    const renderer = render(
      <MenuRow
        icon="log-in"
        label="Mi asistencia"
        role={MenuRowRole.BUTTON}
        action={{ label: 'Cambiar', onPress: action }}
        onPress={jest.fn()}
      />,
    );
    expect(buttonLabels(renderer)).toEqual(
      expect.arrayContaining(['Mi asistencia', 'Cambiar']),
    );
    press(renderer, 'Cambiar');
    expect(action).toHaveBeenCalledTimes(1);
    expect(style(findButton(renderer, 'Cambiar')).minHeight).toBe(56);
  });
});

describe('StatusBand', () => {
  it('says its text politely and offers its actions as buttons of at least 56 dp', () => {
    const onPress = jest.fn();
    const renderer = render(
      <StatusBand
        text="Hay una versión nueva de Klima Onsite."
        tone={BandTone.NEUTRAL}
        actions={[{ label: 'Actualizar', onPress }]}
      />,
    );
    const text = renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.type === 'Text' &&
        node.props.children === 'Hay una versión nueva de Klima Onsite.',
    );
    expect(text.props.accessibilityLiveRegion).toBe('polite');
    expect(style(findButton(renderer, 'Actualizar')).minHeight).toBe(56);
    press(renderer, 'Actualizar');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('a band without actions draws none, and a disabled action refuses presses', () => {
    const none = render(
      <StatusBand text="Aviso" tone={BandTone.WARNING} actions={[]} />,
    );
    expect(buttonLabels(none)).toEqual([]);
    const disabled = render(
      <StatusBand
        text="Aviso"
        tone={BandTone.WARNING}
        actions={[{ label: 'Reintentar', onPress: jest.fn(), disabled: true }]}
      />,
    );
    expect(
      findButton(disabled, 'Reintentar').props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });
});

describe('Sheet', () => {
  it('is closed until opened, titled, and its children are inside', () => {
    const closed = render(
      <Sheet open={false} onClose={jest.fn()} title="Menú">
        <>{'contenido'}</>
      </Sheet>,
    );
    expect(textsOf(closed)).not.toContain('Menú');

    const open = render(
      <Sheet open onClose={jest.fn()} title="Menú">
        <>{'contenido'}</>
      </Sheet>,
    );
    expect(textsOf(open)).toContain('Menú');
  });

  it('closes with the system back, with a tap outside and with its 56 dp «Cerrar»', () => {
    const onClose = jest.fn();
    const renderer = render(
      <Sheet open onClose={onClose} title="Menú">
        <>{'contenido'}</>
      </Sheet>,
    );
    act(() => renderer.root.findByType(Modal).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);

    // The tap outside is the backdrop: it closes, but it is not a second «Cerrar» for a screen reader.
    const [backdrop] = renderer.root.findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        node.props.accessibilityLabel === undefined,
    );
    expect(backdrop.props.accessible).toBe(false);
    expect(backdrop.props.importantForAccessibility).toBe('no');
    act(() => backdrop.props.onPress());
    expect(onClose).toHaveBeenCalledTimes(2);

    const buttons = renderer.root.findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        node.props.accessibilityLabel === 'Cerrar' &&
        typeof node.props.onPress === 'function',
    );
    expect(buttons.length).toBe(1);
    act(() => buttons[0].props.onPress());
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('draws its backdrop with the veil token', () => {
    const renderer = render(
      <Sheet open onClose={jest.fn()} title="Menú">
        <>{'contenido'}</>
      </Sheet>,
    );
    const veil = renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.type === 'View' &&
        [node.props.style]
          .flat(Infinity)
          .some(
            (entry: { backgroundColor?: string } | undefined) =>
              entry?.backgroundColor === JORNADA_COLORS.velo,
          ),
    );
    expect(veil).toBeDefined();
  });

  it('names its close control as asked', () => {
    const renderer = render(
      <Sheet open onClose={jest.fn()} title="Actualiza" closeLabel="Ahora no">
        <>{'contenido'}</>
      </Sheet>,
    );
    expect(buttonLabels(renderer)).toContain('Ahora no');
  });
});
