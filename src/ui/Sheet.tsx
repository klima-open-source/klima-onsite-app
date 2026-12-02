import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BigActionButton, ButtonSize, ButtonVariant } from './BigActionButton';
import { JText } from './JText';
import {
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SHADOW,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
} from './tokens';

/** What the close control says and announces; the sheet is a bottom card, never a new screen. */
const CLOSE_LABEL = 'Cerrar';

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: JORNADA_COLORS.velo,
  },
  card: {
    backgroundColor: JORNADA_COLORS.fondo,
    borderTopLeftRadius: JORNADA_RADIUS.sheet,
    borderTopRightRadius: JORNADA_RADIUS.sheet,
    ...JORNADA_SHADOW.hoja,
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: JORNADA_SPACE.lg,
    maxHeight: '90%',
  },
  grip: {
    alignSelf: 'center',
    width: 48,
    height: 5,
    borderRadius: 3,
    backgroundColor: JORNADA_COLORS.divisor,
    marginBottom: JORNADA_SPACE.md,
  },
  title: { marginBottom: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
});

/**
 * A bottom sheet. The system back closes it (`onRequestClose`), a tap outside
 * closes it, and a «Cerrar» of 56 dp or more is always there for whoever
 * cannot do either.
 */
export function Sheet(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** What the always-present close control says; «Cerrar» when absent. */
  closeLabel?: string;
  /** A sheet whose one action is to close it makes that control the filled 64 dp one; the outline 56 dp otherwise. */
  closeIsTheAction?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const closeLabel = props.closeLabel ?? CLOSE_LABEL;
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={props.open}
      transparent
      animationType="none"
      onRequestClose={props.onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <Pressable
          accessible={false}
          importantForAccessibility="no"
          style={StyleSheet.absoluteFill}
          onPress={props.onClose}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            { paddingBottom: insets.bottom + SCREEN_GUTTER },
          ]}
        >
          <View style={styles.grip} />
          <View style={styles.title}>
            <JText role={TextRole.TITLE} accessibilityRole="header">
              {props.title}
            </JText>
          </View>
          {props.children}
          <View style={styles.gap} />
          <BigActionButton
            label={closeLabel}
            variant={
              props.closeIsTheAction
                ? ButtonVariant.FILLED
                : ButtonVariant.OUTLINE
            }
            size={props.closeIsTheAction ? ButtonSize.XL : ButtonSize.L}
            onPress={props.onClose}
          />
        </View>
      </View>
    </Modal>
  );
}
