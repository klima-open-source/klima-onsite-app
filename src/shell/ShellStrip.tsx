import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JText } from '../ui/JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  SCREEN_GUTTER,
  TONE_COLOR,
  TextRole,
  TextTone,
} from '../ui/tokens';
import { ShellStripKind } from './strip';
import type { ShellStrip } from './strip';

const STRIP_HEIGHT = 56;
const ICON_SIZE = 24;

const styles = StyleSheet.create({
  strip: {
    minHeight: STRIP_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SCREEN_GUTTER,
    backgroundColor: JORNADA_COLORS.fondoSuave,
    borderTopWidth: JORNADA_BORDER.control,
    borderTopColor: JORNADA_COLORS.divisor,
  },
});

/** The 56 dp strip under the attendance stack; the system bar's inset goes below it. */
export function ShellStripBar(props: {
  strip: ShellStrip;
  onPress: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const back = props.strip.kind === ShellStripKind.BACK_TO_KLIMA;
  const color = TONE_COLOR[TextTone.DEFAULT];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.strip.label}
      onPress={props.onPress}
      style={[styles.strip, { paddingBottom: insets.bottom }]}
    >
      {back ? (
        <Feather name="chevron-left" size={ICON_SIZE} color={color} />
      ) : null}
      <JText role={TextRole.LABEL}>{props.strip.label}</JText>
      {back ? null : (
        <Feather name="chevron-right" size={ICON_SIZE} color={color} />
      )}
    </Pressable>
  );
}
