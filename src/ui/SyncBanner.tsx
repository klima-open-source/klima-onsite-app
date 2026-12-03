import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { JText } from './JText';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  TextRole,
  TextTone,
} from './tokens';

const ICON_BOX = 40;
const ICON_SIZE = 22;
const ACTION_HEIGHT = 56;

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: JORNADA_COLORS.aviso,
    borderRadius: JORNADA_RADIUS.tarjeta,
    paddingVertical: JORNADA_SPACE.md,
    paddingHorizontal: JORNADA_SPACE.md,
    ...JORNADA_SHADOW.tarjeta,
  },
  iconBox: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: JORNADA_RADIUS.campo,
    backgroundColor: JORNADA_COLORS.fondo,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: JORNADA_SPACE.md,
  },
  texts: { flex: 1 },
  action: {
    minHeight: ACTION_HEIGHT,
    justifyContent: 'center',
    marginLeft: JORNADA_SPACE.sm,
    paddingHorizontal: JORNADA_SPACE.lg,
    borderRadius: JORNADA_RADIUS.control,
    backgroundColor: JORNADA_COLORS.marca,
  },
  disabled: { opacity: 0.4 },
});

/**
 * The attendance's «Sincronización pendiente» banner: an amber card with a
 * cloud icon in a white square, what waits and how it goes out («N por enviar»,
 * «sale solo cuando haya señal»), and, when it can be pushed, a navy pill that
 * says what it does. Announced politely.
 */
export function SyncBanner(props: {
  title: string;
  line: string;
  action?: { label: string; onPress: () => void; disabled?: boolean };
}): React.JSX.Element {
  const { action } = props;
  return (
    <View style={styles.banner}>
      <View
        style={styles.iconBox}
        importantForAccessibility="no-hide-descendants"
      >
        <Feather
          name="cloud-off"
          size={ICON_SIZE}
          color={JORNADA_COLORS.avisoTinta}
        />
      </View>
      <View style={styles.texts}>
        <JText role={TextRole.LABEL} tone={TextTone.DEFAULT}>
          {props.title}
        </JText>
        <JText
          role={TextRole.BODY}
          tone={TextTone.WARNING}
          accessibilityLiveRegion="polite"
        >
          {props.line}
        </JText>
      </View>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label}
          accessibilityState={{ disabled: Boolean(action.disabled) }}
          disabled={action.disabled}
          onPress={action.onPress}
          style={[styles.action, action.disabled && styles.disabled]}
        >
          <JText role={TextRole.LABEL} tone={TextTone.ON_BRAND}>
            {action.label}
          </JText>
        </Pressable>
      ) : null}
    </View>
  );
}
