import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { JText } from './JText';
import {
  ICON_STROKE,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  TONE_COLOR,
  TextRole,
  TextTone,
} from './tokens';

export enum MenuRowRole {
  BUTTON = 'button',
  SWITCH = 'switch',
}

export interface MenuRowProps {
  /** A Feather glyph name. */
  icon?: string;
  /** The attendance's own picture instead of a glyph (`src/onsite/look/icons.ts`). */
  image?: ImageSourcePropType;
  label: string;
  detail?: string;
  trailing?: string;
  badge?: number;
  checked?: boolean;
  role: MenuRowRole;
  onPress: () => void;
  disabled?: boolean;
}

const ROW_HEIGHT = 56;
const ROW_HEIGHT_WITH_DETAIL = 64;
const ICON_SIZE = 24;
/** The attendance's settings rows: the icon in a soft square. */
const ICON_BOX = 36;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ROW_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: JORNADA_COLORS.divisor,
  },
  withDetail: { minHeight: ROW_HEIGHT_WITH_DETAIL },
  disabled: { opacity: 0.4 },
  icon: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: JORNADA_RADIUS.campo,
    backgroundColor: JORNADA_COLORS.fondoSuave,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: JORNADA_SPACE.md,
  },
  picture: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    resizeMode: 'contain',
    tintColor: ICON_STROKE,
  },
  press: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ROW_HEIGHT,
    paddingVertical: JORNADA_SPACE.sm,
    // A value on the right keeps its distance from the edge of the row.
    paddingRight: JORNADA_SPACE.md,
  },
  texts: { flex: 1 },
  trailing: { marginLeft: JORNADA_SPACE.md },
});

/** One line of the menu: at least 56 dp (64 with a detail), a switch announces its state in words. */
export function MenuRow(props: MenuRowProps): React.JSX.Element {
  const { label, detail, trailing, badge, checked, role, disabled } = props;
  const isSwitch = role === MenuRowRole.SWITCH;
  const spoken = [label, detail, trailing, badge ? String(badge) : undefined]
    .filter(Boolean)
    .join('. ');
  return (
    <View style={[styles.row, detail ? styles.withDetail : null]}>
      <Pressable
        accessibilityRole={role}
        accessibilityLabel={spoken}
        accessibilityState={
          isSwitch ? { checked: Boolean(checked), disabled } : { disabled }
        }
        disabled={disabled}
        onPress={props.onPress}
        style={[styles.press, disabled && styles.disabled]}
      >
        <View style={styles.icon}>
          {props.image ? (
            <Image
              source={props.image}
              style={styles.picture}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          ) : props.icon ? (
            <Feather
              name={props.icon}
              size={ICON_SIZE}
              color={JORNADA_COLORS.marca}
            />
          ) : null}
        </View>
        <View style={styles.texts}>
          <JText role={TextRole.LABEL}>{label}</JText>
          {detail ? (
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {detail}
            </JText>
          ) : null}
        </View>
        {trailing ? (
          <View style={styles.trailing}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {trailing}
            </JText>
          </View>
        ) : null}
        {badge ? (
          <View style={styles.trailing}>
            <JText role={TextRole.LABEL}>{String(badge)}</JText>
          </View>
        ) : null}
        {isSwitch ? (
          <Feather
            name={checked ? 'check-square' : 'square'}
            size={ICON_SIZE}
            color={TONE_COLOR[TextTone.DEFAULT]}
            style={styles.trailing}
          />
        ) : null}
      </Pressable>
    </View>
  );
}
