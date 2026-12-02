import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { JText } from './JText';
import {
  ICON_STROKE,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  TextRole,
  TextTone,
} from './tokens';

const ICON = 22;

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    minHeight: 48,
    backgroundColor: JORNADA_COLORS.fondo,
    borderRadius: JORNADA_RADIUS.control,
    borderWidth: 1,
    borderColor: JORNADA_COLORS.divisorSuave,
    paddingVertical: JORNADA_SPACE.sm,
    paddingHorizontal: JORNADA_SPACE.lg,
    ...JORNADA_SHADOW.tarjeta,
  },
  icon: {
    width: ICON,
    height: ICON,
    resizeMode: 'contain',
    tintColor: ICON_STROKE,
  },
  text: { flex: 1, marginLeft: JORNADA_SPACE.sm },
});

/**
 * The place pill of the attendance's home — icon, name — with its soft shadow.
 * It only says where: there is no chevron because it opens nothing.
 */
export function PlacePill(props: {
  label: string;
  icon: ImageSourcePropType;
}): React.JSX.Element {
  return (
    <View style={styles.pill} accessible accessibilityLabel={props.label}>
      <Image
        source={props.icon}
        style={styles.icon}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <View style={styles.text}>
        <JText role={TextRole.LABEL} tone={TextTone.SOFT} numberOfLines={2}>
          {props.label}
        </JText>
      </View>
    </View>
  );
}
