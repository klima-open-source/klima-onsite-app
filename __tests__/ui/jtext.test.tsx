/**
 * @jest-environment node
 */
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { JText } from '../../src/ui/JText';
import {
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  MIN_TEXT_SP,
  TONE_COLOR,
  TextRole,
  TextTone,
} from '../../src/ui/tokens';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(element: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer.root.findByType(Text);
}

describe('JText', () => {
  it('applies the role of the scale, never under 18 sp, and the default tone', () => {
    for (const role of Object.values(TextRole)) {
      const node = textOf(<JText role={role}>Hola</JText>);
      const style = StyleSheet.flatten(node.props.style);
      expect(style).toMatchObject({
        ...JORNADA_TYPE[role],
        color: TONE_COLOR[TextTone.DEFAULT],
      });
      expect(style.fontSize).toBeGreaterThanOrEqual(18);
    }
  });

  it('scales with the system but never past 1.4', () => {
    const node = textOf(<JText role={TextRole.BODY}>Hola</JText>);
    expect(node.props.allowFontScaling).toBe(true);
    expect(node.props.maxFontSizeMultiplier).toBe(MAX_FONT_SCALE);
    expect(MAX_FONT_SCALE).toBe(1.4);
  });

  it('colors by tone and passes the accessibility props through', () => {
    const node = textOf(
      <JText
        role={TextRole.BODY}
        tone={TextTone.DANGER}
        numberOfLines={2}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        Sin señal
      </JText>,
    );
    expect(StyleSheet.flatten(node.props.style).color).toBe(
      TONE_COLOR[TextTone.DANGER],
    );
    expect(node.props.numberOfLines).toBe(2);
    expect(node.props.accessibilityRole).toBe('alert');
    expect(node.props.accessibilityLiveRegion).toBe('polite');
  });

  it('a text kept to its lines shrinks, but never under 18 sp: text already at 18 sp never shrinks (M-R2-3)', () => {
    expect(MIN_TEXT_SP).toBe(18);
    for (const role of Object.values(TextRole)) {
      const node = textOf(
        <JText role={role} fitLines={1}>
          Hola
        </JText>,
      );
      const { fontSize } = JORNADA_TYPE[role];
      const scale = node.props.adjustsFontSizeToFit
        ? node.props.minimumFontScale
        : 1;
      expect([role, fontSize * scale >= MIN_TEXT_SP]).toEqual([role, true]);
    }
    const body = textOf(
      <JText role={TextRole.BODY} fitLines={2}>
        Grabar segundo audio
      </JText>,
    );
    expect(body.props.minimumFontScale ?? 1).toBe(1);
  });
});
