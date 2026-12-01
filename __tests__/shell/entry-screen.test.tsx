/**
 * @jest-environment node
 */
import React from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TestRenderer, { act } from 'react-test-renderer';
import { EntryScreen, LOGO_TEST_ID } from '../../src/shell/EntryScreen';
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
        <EntryScreen onAttendance={jest.fn()} onAccount={jest.fn()} />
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
      expect.stringMatching(/^ENTRAR CON MI CUENTA/),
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
    expect(buttonLabels(renderer).length).toBe(2);
    expect(textsOf(renderer)).toContain('Una app de Solé');
    const rows = renderer.root.findAll(
      node =>
        flat(node.props.style).flexDirection === 'row' && doorsIn(node) >= 2,
    );
    expect(rows).toEqual([]);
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
