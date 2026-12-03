/** A row of choices of which one is chosen, each a button of at least 56 dp: the kind of a movement, its unit. */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { JText } from '../../ui/JText';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  TextRole,
  TextTone,
} from '../../ui/tokens';

const CHIP_HEIGHT = 56;

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: JORNADA_SPACE.xs },
  chip: {
    minHeight: CHIP_HEIGHT,
    minWidth: CHIP_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: JORNADA_SPACE.md,
    borderWidth: JORNADA_BORDER.control,
    borderRadius: JORNADA_RADIUS.control,
    borderColor: JORNADA_COLORS.marca,
    backgroundColor: JORNADA_COLORS.fondo,
    marginRight: JORNADA_SPACE.sm,
    marginBottom: JORNADA_SPACE.sm,
  },
  chosen: { backgroundColor: JORNADA_COLORS.marca },
});

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

export function ChoiceChips<T extends string>(props: {
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
}): React.JSX.Element {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={props.label} style={styles.wrap}>
      {props.options.map(option => {
        const chosen = option.value === props.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: chosen }}
            onPress={() => props.onChange(option.value)}
            style={[styles.chip, chosen && styles.chosen]}
          >
            <JText
              role={TextRole.LABEL}
              tone={chosen ? TextTone.ON_ACTION : TextTone.DEFAULT}
            >
              {option.label}
            </JText>
          </Pressable>
        );
      })}
    </View>
  );
}
