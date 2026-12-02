import React from 'react';
import { StyleSheet, Text } from 'react-native';
import type { AccessibilityRole } from 'react-native';
import {
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  TONE_COLOR,
  TextRole,
  TextTone,
} from './tokens';

export interface JTextProps {
  role: TextRole;
  tone?: TextTone;
  children: React.ReactNode;
  numberOfLines?: number;
  /** A link-like text (a quiet button). */
  underline?: boolean;
  accessibilityRole?: AccessibilityRole;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
}

const styles = StyleSheet.create({
  underline: { textDecorationLine: 'underline' },
});

/** Every text of the field screens: a role from the scale (never under 18 sp), in a tone that reads at 7:1. */
export function JText(props: JTextProps): React.JSX.Element {
  const { role, tone = TextTone.DEFAULT, underline, children, ...rest } = props;
  return (
    <Text
      {...rest}
      allowFontScaling
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={[
        JORNADA_TYPE[role],
        { color: TONE_COLOR[tone] },
        underline ? styles.underline : null,
      ]}
    >
      {children}
    </Text>
  );
}
