/**
 * @jest-environment node
 */
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import TestRenderer, { act } from 'react-test-renderer';
import type { ReactTestInstance } from 'react-test-renderer';
import Feather from 'react-native-vector-icons/Feather';
import { ShellStripBar } from '../../src/shell/ShellStrip';
import { ShellStripKind } from '../../src/shell/strip';
import { STRIP_TEXTS } from '../../src/shell/texts';
import { SCREEN_GUTTER } from '../../src/ui/tokens';

function flat(style: unknown): Record<string, unknown> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

function renderStrip(
  kind: ShellStripKind,
  label: string,
  insets = { top: 0, left: 0, right: 0, bottom: 16 },
) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 360, height: 640 },
          insets,
        }}
      >
        <ShellStripBar strip={{ kind, label }} onPress={jest.fn()} />
      </SafeAreaProvider>,
    );
  });
  return renderer;
}

/** The host View right around a node: what lays it out in the row. */
function wrapperOf(node: ReactTestInstance): ReactTestInstance {
  let current = node.parent;
  while (
    current &&
    !(typeof current.type === 'string' && current.type === 'View')
  ) {
    current = current.parent;
  }
  if (!current) throw new Error('No View around the node.');
  return current;
}

function row(renderer: TestRenderer.ReactTestRenderer): ReactTestInstance {
  return renderer.root.find(
    node =>
      typeof node.type === 'string' &&
      node.props.accessibilityRole === 'button' &&
      flat(node.props.style).flexDirection === 'row',
  );
}

const LONG = STRIP_TEXTS.signIn; // «¿Residente u oficina? Entra con tu cuenta»: two lines at 360 dp

describe('the strip under the attendance stack', () => {
  it.each([
    [ShellStripKind.SIGN_IN, LONG],
    [ShellStripKind.BACK_TO_KLIMA, STRIP_TEXTS.backToHome],
    [ShellStripKind.BACK_TO_KLIMA, STRIP_TEXTS.backToBoard],
  ])(
    '%s: the text wraps in what is left and the chevron keeps its size',
    (kind, label) => {
      const renderer = renderStrip(kind, label);
      const text = renderer.root.find(
        node =>
          typeof node.type === 'string' &&
          node.type === 'Text' &&
          node.props.children === label,
      );
      const textBox = flat(wrapperOf(text).props.style);
      expect(textBox.flexShrink).toBe(1);

      const [chevron] = renderer.root.findAllByType(Feather);
      const iconBox = flat(wrapperOf(chevron).props.style);
      expect(iconBox.flexShrink).toBe(0);
      expect(iconBox.width).toBe(chevron.props.size);
      // Some air between the text and the chevron, on whichever side it is.
      expect(
        Number(iconBox.marginLeft ?? 0) + Number(iconBox.marginRight ?? 0),
      ).toBeGreaterThan(0);
    },
  );

  it('keeps the gutter on both sides, after any side inset (landscape, notch)', () => {
    const plain = flat(
      row(renderStrip(ShellStripKind.SIGN_IN, LONG)).props.style,
    );
    expect(plain.paddingLeft).toBe(SCREEN_GUTTER);
    expect(plain.paddingRight).toBe(SCREEN_GUTTER);

    const sides = flat(
      row(
        renderStrip(ShellStripKind.SIGN_IN, LONG, {
          top: 0,
          left: 44,
          right: 24,
          bottom: 0,
        }),
      ).props.style,
    );
    expect(sides.paddingLeft).toBe(SCREEN_GUTTER + 44);
    expect(sides.paddingRight).toBe(SCREEN_GUTTER + 24);
  });

  it('the chevron points the way: forward to sign in, back to Klima', () => {
    const forward = renderStrip(ShellStripKind.SIGN_IN, LONG);
    expect(forward.root.findAllByType(Feather).map(n => n.props.name)).toEqual([
      'chevron-right',
    ]);
    const back = renderStrip(
      ShellStripKind.BACK_TO_KLIMA,
      STRIP_TEXTS.backToHome,
    );
    expect(back.root.findAllByType(Feather).map(n => n.props.name)).toEqual([
      'chevron-left',
    ]);
  });
});
