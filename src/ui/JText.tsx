import React from 'react';
import { StyleSheet, Text } from 'react-native';
import type { AccessibilityRole } from 'react-native';
import {
  JORNADA_FONT,
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  MIN_FIT_SCALE,
  MIN_TEXT_SP,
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
  /** Centred, as inside a round button. */
  centered?: boolean;
  /**
   * Keeps to this many lines, shrinking (down to `MIN_FIT_SCALE`, never under
   * `MIN_TEXT_SP`) rather than breaking a word: a button's verb on a narrow
   * phone or at 130 %. Text already at 18 sp does not shrink at all.
   */
  fitLines?: number;
  accessibilityRole?: AccessibilityRole;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
}

const styles = StyleSheet.create({
  underline: { textDecorationLine: 'underline' },
  centered: { textAlign: 'center' },
});

/** Every text of the field screens: a role from the scale (never under 18 sp), in a tone that reads at 7:1. */
export function JText(props: JTextProps): React.JSX.Element {
  const {
    role,
    tone = TextTone.DEFAULT,
    underline,
    centered,
    fitLines,
    children,
    ...rest
  } = props;
  const fit =
    fitLines === undefined
      ? {}
      : {
          numberOfLines: fitLines,
          adjustsFontSizeToFit: true,
          minimumFontScale: Math.max(
            MIN_FIT_SCALE,
            MIN_TEXT_SP / JORNADA_TYPE[role].fontSize,
          ),
        };
  return (
    <Text
      {...rest}
      {...fit}
      allowFontScaling
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={[
        JORNADA_FONT,
        JORNADA_TYPE[role],
        { color: TONE_COLOR[tone] },
        underline ? styles.underline : null,
        centered ? styles.centered : null,
      ]}
    >
      {children}
    </Text>
  );
}
