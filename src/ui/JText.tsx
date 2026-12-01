import React from 'react';
import { Text } from 'react-native';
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
  accessibilityRole?: AccessibilityRole;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
}

/** Every text of the field screens: a role from the scale (never under 18 sp), in a tone that reads at 7:1. */
export function JText(props: JTextProps): React.JSX.Element {
  const { role, tone = TextTone.DEFAULT, children, ...rest } = props;
  return (
    <Text
      {...rest}
      allowFontScaling
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={[JORNADA_TYPE[role], { color: TONE_COLOR[tone] }]}
    >
      {children}
    </Text>
  );
}
