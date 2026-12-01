import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JText } from '../ui/JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_SPACE,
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
    backgroundColor: JORNADA_COLORS.fondoSuave,
    borderTopWidth: JORNADA_BORDER.control,
    borderTopColor: JORNADA_COLORS.divisor,
  },
  // The text takes what the chevron leaves and wraps there: it never pushes the chevron out.
  label: { flexGrow: 1, flexShrink: 1 },
  icon: { width: ICON_SIZE, flexShrink: 0, alignItems: 'center' },
  iconAfter: { marginLeft: JORNADA_SPACE.sm },
  iconBefore: { marginRight: JORNADA_SPACE.sm },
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
      style={[
        styles.strip,
        {
          paddingBottom: insets.bottom,
          // In landscape a notch or the system bar can sit at a side: the gutter starts after it.
          paddingLeft: SCREEN_GUTTER + insets.left,
          paddingRight: SCREEN_GUTTER + insets.right,
        },
      ]}
    >
      {back ? (
        <View style={[styles.icon, styles.iconBefore]}>
          <Feather name="chevron-left" size={ICON_SIZE} color={color} />
        </View>
      ) : null}
      <View style={styles.label}>
        <JText role={TextRole.LABEL}>{props.strip.label}</JText>
      </View>
      {back ? null : (
        <View style={[styles.icon, styles.iconAfter]}>
          <Feather name="chevron-right" size={ICON_SIZE} color={color} />
        </View>
      )}
    </Pressable>
  );
}
