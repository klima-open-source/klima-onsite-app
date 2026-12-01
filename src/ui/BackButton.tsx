import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { JText } from './JText';
import { JORNADA_SPACE, TONE_COLOR, TextRole, TextTone } from './tokens';

const TARGET = 56;
const ICON_SIZE = 24;

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TARGET,
    minWidth: TARGET,
    paddingRight: JORNADA_SPACE.md,
  },
});

/** «‹ Volver», at the top left of a screen that has no system header: a 56 dp target. */
export function BackButton(props: {
  label: string;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={styles.button}
    >
      <Feather
        name="chevron-left"
        size={ICON_SIZE}
        color={TONE_COLOR[TextTone.DEFAULT]}
      />
      <JText role={TextRole.LABEL}>{props.label}</JText>
    </Pressable>
  );
}
