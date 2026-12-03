/**
 * @jest-environment node
 */
import React from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import {
  BUTTON_HEIGHT,
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../src/ui/BigActionButton';
import type { BigActionButtonProps } from '../../src/ui/BigActionButton';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  PRESS_SETTLE_MS,
} from '../../src/ui/tokens';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function render(props: Partial<BigActionButtonProps> = {}) {
  const onPress = jest.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <BigActionButton
        label="ENVIAR"
        variant={ButtonVariant.FILLED}
        size={ButtonSize.XL}
        onPress={onPress}
        {...props}
      />,
    );
  });
  const pressable = () =>
    renderer.root.findAll(
      node =>
        node.props.accessibilityRole === 'button' &&
        typeof node.props.onPress === 'function',
    )[0];
  const press = () => act(() => pressable().props.onPress());
  return { renderer, onPress, pressable, press };
}

function styleOf(node: TestRenderer.ReactTestInstance) {
  const { style } = node.props;
  return StyleSheet.flatten(
    typeof style === 'function' ? style({ pressed: false }) : style,
  );
}

beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-01T20:00:00Z') });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('BigActionButton', () => {
  it('a press calls onPress once', () => {
    const t = render();
    t.press();
    expect(t.onPress).toHaveBeenCalledTimes(1);
  });

  it('a second press within the settle time does nothing', () => {
    const t = render();
    t.press();
    jest.advanceTimersByTime(PRESS_SETTLE_MS - 1);
    t.press();
    expect(t.onPress).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    t.press();
    expect(t.onPress).toHaveBeenCalledTimes(2);
  });

  it('busy shows a spinner and refuses presses', () => {
    const t = render({ busy: true });
    expect(t.renderer.root.findAllByType(ActivityIndicator)).toHaveLength(1);
    t.press();
    expect(t.onPress).not.toHaveBeenCalled();
    expect(t.pressable().props.accessibilityState).toMatchObject({
      busy: true,
      disabled: true,
    });
  });

  it('disabled refuses presses and says so to screen readers', () => {
    const t = render({ disabled: true });
    t.press();
    expect(t.onPress).not.toHaveBeenCalled();
    expect(t.pressable().props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(t.renderer.root.findAllByType(ActivityIndicator)).toHaveLength(0);
    // Grey, not a faded copy of the active one.
    expect(styleOf(t.pressable()).opacity).toBeUndefined();
    expect(styleOf(t.pressable()).backgroundColor).toBe(
      JORNADA_COLORS.desactivadoFondo,
    );
    expect(styleOf(t.pressable()).borderColor).toBe(
      JORNADA_COLORS.desactivadoBorde,
    );
  });

  it('label, sublabel and hint reach the accessibility label', () => {
    const t = render({
      label: 'MARCAR ENTRADA',
      sublabel: 'Con tu cara',
      accessibilityHint: 'Abre la cámara',
    });
    expect(t.pressable().props.accessibilityRole).toBe('button');
    expect(t.pressable().props.accessibilityLabel).toBe(
      'MARCAR ENTRADA. Con tu cara',
    );
    expect(t.pressable().props.accessibilityHint).toBe('Abre la cámara');
  });

  it('every size is at least 56 dp tall, and the door is 80', () => {
    for (const size of Object.values(ButtonSize)) {
      const t = render({ size });
      expect(styleOf(t.pressable()).minHeight).toBe(BUTTON_HEIGHT[size]);
      expect(styleOf(t.pressable()).minHeight).toBeGreaterThanOrEqual(56);
    }
    expect(BUTTON_HEIGHT[ButtonSize.DOOR]).toBe(80);
  });

  it('the label and the sublabel are never under 18 sp', () => {
    const t = render({ sublabel: 'Con tu cara', size: ButtonSize.L });
    const sizes = t.renderer.root
      .findAll(node => typeof node.type === 'string' && node.type === 'Text')
      .map(node => StyleSheet.flatten(node.props.style).fontSize);
    expect(sizes.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(18);
  });

  it('the variants follow the design: filled in marca, outline in marca and danger with a 2 dp border', () => {
    const filled = styleOf(
      render({ variant: ButtonVariant.FILLED }).pressable(),
    );
    expect(filled.backgroundColor).toBe(JORNADA_COLORS.marca);
    const outline = styleOf(
      render({ variant: ButtonVariant.OUTLINE }).pressable(),
    );
    expect([outline.borderWidth, outline.borderColor]).toEqual([
      2,
      JORNADA_COLORS.marca,
    ]);
    const danger = styleOf(
      render({ variant: ButtonVariant.DANGER }).pressable(),
    );
    expect([danger.borderWidth, danger.borderColor]).toEqual([
      2,
      JORNADA_COLORS.peligro,
    ]);
    expect(
      styleOf(render({ variant: ButtonVariant.QUIET }).pressable()).borderColor,
    ).toBe('transparent');
  });

  it('every variant is a pill, as the buttons of the attendance', () => {
    for (const variant of Object.values(ButtonVariant)) {
      expect(styleOf(render({ variant }).pressable()).borderRadius).toBe(
        JORNADA_RADIUS.control,
      );
    }
  });

  it('the quiet variant reads as a link: underlined, never filled', () => {
    const t = render({ variant: ButtonVariant.QUIET, label: 'Entrar' });
    const label = t.renderer.root.find(
      node =>
        typeof node.type === 'string' &&
        node.type === 'Text' &&
        node.props.children === 'Entrar',
    );
    expect(StyleSheet.flatten(label.props.style).textDecorationLine).toBe(
      'underline',
    );
  });

  it('focus draws a 3 dp ring in the focus color', () => {
    const t = render({ variant: ButtonVariant.OUTLINE });
    act(() => t.pressable().props.onFocus());
    const focused = styleOf(t.pressable());
    expect([focused.borderWidth, focused.borderColor]).toEqual([
      3,
      JORNADA_COLORS.foco,
    ]);
    act(() => t.pressable().props.onBlur());
    expect(styleOf(t.pressable()).borderWidth).toBe(2);
  });
  it('the focus ring changes no layout: border plus padding stay the same', () => {
    const t = render({ variant: ButtonVariant.OUTLINE });
    const total = (style: ReturnType<typeof styleOf>) => [
      (style.borderWidth ?? 0) + (style.paddingHorizontal ?? 0),
      (style.borderWidth ?? 0) + (style.paddingVertical ?? 0),
      style.minHeight,
    ];
    const before = total(styleOf(t.pressable()));
    act(() => t.pressable().props.onFocus());
    expect(total(styleOf(t.pressable()))).toEqual(before);
  });

  it('a clock that jumps backwards does not freeze the button', () => {
    const t = render();
    t.press();
    jest.setSystemTime(Date.now() - 60_000);
    t.press();
    expect(t.onPress).toHaveBeenCalledTimes(2);
  });
});
