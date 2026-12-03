/**
 * @jest-environment node
 */
import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TestRenderer, { act } from 'react-test-renderer';
import { EntryScreen, LOGO_TEST_ID } from '../../src/shell/EntryScreen';
import { JORNADA_COLORS } from '../../src/ui/tokens';
import { buttonLabels, textsOf } from '../../test-support/screen';

function renderAt(width: number, height: number) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width, height },
          insets: { top: 24, left: 0, right: 0, bottom: 0 },
        }}
      >
        <EntryScreen
          onAttendance={jest.fn()}
          onAccount={jest.fn()}
          onOffice={jest.fn()}
        />
      </SafeAreaProvider>,
    );
  });
  return renderer;
}

/** How many different doors (buttons) a node contains. */
function doorsIn(node: TestRenderer.ReactTestInstance): number {
  return new Set(
    node
      .findAll(n => n.props.accessibilityRole === 'button')
      .map(n => n.props.accessibilityLabel),
  ).size;
}

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

describe('Inicio on a short, wide screen (760×360)', () => {
  it('scrolls, with a visible scrollbar, and both doors are inside what scrolls', () => {
    const renderer = renderAt(760, 360);
    const scroll = renderer.root.findByType(ScrollView);
    expect(scroll.props.persistentScrollbar).toBe(true);
    expect(flat(scroll.props.contentContainerStyle).flexGrow).toBe(1);
    expect(flat(scroll.props.contentContainerStyle).flex).toBeUndefined();
    const inside = scroll.findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function',
    );
    expect(inside.map(node => node.props.accessibilityLabel)).toEqual([
      expect.stringMatching(/^MARCAR ASISTENCIA/),
      'Soy residente, almacenista o SST. Activar mi cuenta',
      'Soy de la oficina',
    ]);
  });

  it('puts the doors side by side, so the first is fully in view', () => {
    const renderer = renderAt(760, 360);
    const row = renderer.root.find(
      node =>
        flat(node.props.style).flexDirection === 'row' && doorsIn(node) >= 2,
    );
    expect(row).toBeDefined();
  });
});

describe('Inicio on a phone in portrait (360×760)', () => {
  it('stacks the doors and keeps the footer sentence', () => {
    const renderer = renderAt(360, 760);
    expect(buttonLabels(renderer).length).toBe(3);
    expect(textsOf(renderer)).toContain('Una app de Solé');
    const rows = renderer.root.findAll(
      node =>
        flat(node.props.style).flexDirection === 'row' && doorsIn(node) >= 2,
    );
    expect(rows).toEqual([]);
  });
});

describe('Inicio as the home of a phone that only marks attendance', () => {
  function style(node: TestRenderer.ReactTestInstance) {
    const { style: given } = node.props;
    return flat(
      typeof given === 'function' ? given({ pressed: false }) : given,
    );
  }
  function button(renderer: TestRenderer.ReactTestRenderer, label: string) {
    return renderer.root.find(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function' &&
        String(node.props.accessibilityLabel).startsWith(label),
    );
  }

  it('has the light header of every screen, with the app and what it is for', () => {
    const renderer = renderAt(360, 760);
    const header = renderer.root.find(
      node =>
        typeof node.type === 'string' && node.props.testID === 'screen-header',
    );
    expect(flat(header.props.style).backgroundColor).toBe(JORNADA_COLORS.fondo);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Klima Onsite',
        'Asistencia y reportes de obra, con o sin señal.',
      ]),
    );
  });

  it('attendance is the main area: what it does, then the one filled button', () => {
    const renderer = renderAt(360, 760);
    expect(textsOf(renderer)).toEqual(
      expect.arrayContaining([
        'Marca tu entrada y tu salida',
        'Dos segundos, con tu cara. Funciona sin internet.',
      ]),
    );
    const mark = button(renderer, 'MARCAR ASISTENCIA');
    expect(style(mark).backgroundColor).toBe(JORNADA_COLORS.marca);
    expect(style(mark).minHeight).toBe(80);
  });

  it('activating an account is there, clearly lighter than attendance: an outline, never filled', () => {
    const renderer = renderAt(360, 760);
    const account = button(renderer, 'Soy residente, almacenista o SST');
    expect(style(account).backgroundColor).toBe(JORNADA_COLORS.fondo);
    expect(style(account).minHeight).toBeGreaterThanOrEqual(56);
  });

  it('the office has a small quiet link of its own, never filled', () => {
    const renderer = renderAt(360, 760);
    const office = button(renderer, 'Soy de la oficina');
    expect(style(office).backgroundColor).toBe('transparent');
    expect(style(office).minHeight).toBeGreaterThanOrEqual(56);
  });

  it('shows no attendance times: on a phone with no profile there is none to show', () => {
    const renderer = renderAt(360, 760);
    expect(textsOf(renderer).join(' ')).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it('each door does what it did', () => {
    const onAttendance = jest.fn();
    const onAccount = jest.fn();
    const onOffice = jest.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 360, height: 760 },
            insets: { top: 24, left: 0, right: 0, bottom: 0 },
          }}
        >
          <EntryScreen
            onAttendance={onAttendance}
            onAccount={onAccount}
            onOffice={onOffice}
          />
        </SafeAreaProvider>,
      );
    });
    act(() => button(renderer, 'MARCAR ASISTENCIA').props.onPress());
    act(() => button(renderer, 'Soy residente').props.onPress());
    act(() => button(renderer, 'Soy de la oficina').props.onPress());
    expect(onAttendance).toHaveBeenCalledTimes(1);
    expect(onAccount).toHaveBeenCalledTimes(1);
    expect(onOffice).toHaveBeenCalledTimes(1);
  });

  it('the invitation is only there when it is given, closable, and leads to the same place', () => {
    const none = renderAt(360, 760);
    expect(textsOf(none)).not.toContain('¿Reportas en tu obra?');
    const onActivate = jest.fn();
    const onDismiss = jest.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 360, height: 760 },
            insets: { top: 24, left: 0, right: 0, bottom: 0 },
          }}
        >
          <EntryScreen
            onAttendance={jest.fn()}
            onAccount={jest.fn()}
            onOffice={jest.fn()}
            invite={{ onActivate, onDismiss }}
          />
        </SafeAreaProvider>,
      );
    });
    expect(textsOf(renderer)).toContain('¿Reportas en tu obra?');
    act(() => button(renderer, 'Activar mi cuenta').props.onPress());
    act(() => button(renderer, 'Ahora no').props.onPress());
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(button(renderer, 'Activar mi cuenta').props.style).toBeDefined();
  });
});

describe('the logo on Inicio', () => {
  // Android draws its default focus highlight — a light grey square — on a focused view.
  // Once the phone leaves touch mode (a key or the back key, then a rotation) the first
  // focusable view takes the focus: the logo must not be one, it is not a control.
  function logoOf(renderer: TestRenderer.ReactTestRenderer) {
    return renderer.root.find(
      node =>
        typeof node.type === 'string' && node.props.testID === LOGO_TEST_ID,
    );
  }

  function renderWith(onLogoLongPress?: () => void) {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 760, height: 360 },
            insets: { top: 0, left: 0, right: 0, bottom: 0 },
          }}
        >
          <EntryScreen
            onAttendance={jest.fn()}
            onAccount={jest.fn()}
            onOffice={jest.fn()}
            onLogoLongPress={onLogoLongPress}
          />
        </SafeAreaProvider>,
      );
    });
    return renderer;
  }

  it('in a release build it is a plain image: nothing to press, nothing to focus', () => {
    const logo = logoOf(renderWith(undefined));
    expect(logo.props.focusable).not.toBe(true);
    expect(logo.props.onClick).toBeUndefined();
    expect(logo.props.onResponderGrant).toBeUndefined();
  });

  it('with the diagnostics long press it still never takes the focus', () => {
    const onLogoLongPress = jest.fn();
    const logo = logoOf(renderWith(onLogoLongPress));
    expect(logo.props.focusable).toBe(false);
  });

  it.each([
    ['in a release build', undefined],
    ['with the diagnostics long press', jest.fn()],
  ])(
    '%s it is decoration for a screen reader: the header names the app',
    (_, press) => {
      const renderer = renderWith(press);
      const logo = logoOf(renderer);
      expect(logo.props.accessible).toBe(false);
      expect(logo.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(logo.props.accessibilityElementsHidden).toBe(true);
      expect(logo.props.accessibilityLabel).toBeUndefined();
      const header = renderer.root.find(
        node =>
          typeof node.type === 'string' &&
          node.props.accessibilityRole === 'header' &&
          JSON.stringify(node.children).includes('Klima Onsite'),
      );
      expect(header).toBeTruthy();
    },
  );
});
