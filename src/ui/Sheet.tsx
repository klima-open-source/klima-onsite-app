import React, { useEffect, useRef } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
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
  // What the sheet says scrolls inside the card, so a short phone with the keyboard open still reaches all of it;
  // the close control stays below it, always in view.
  body: { flexShrink: 1 },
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
  /**
   * Changes when something appeared that must be seen (an error above the action): the content scrolls to its end, so
   * the message and the button are in view with the keyboard open.
   */
  revealKey?: unknown;
  children: React.ReactNode;
}): React.JSX.Element {
  const closeLabel = props.closeLabel ?? CLOSE_LABEL;
  const insets = useSafeAreaInsets();
  const body = useRef<ScrollView>(null);
  const { revealKey } = props;
  useEffect(() => {
    if (revealKey === undefined || revealKey === null) return undefined;
    const timer = setTimeout(
      () => body.current?.scrollToEnd({ animated: true }),
      0,
    );
    return () => clearTimeout(timer);
  }, [revealKey]);
  return (
    <Modal
      visible={props.open}
      transparent
      animationType="none"
      onRequestClose={props.onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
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
          <ScrollView
            ref={body}
            style={styles.body}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
          >
            {props.children}
          </ScrollView>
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
      </KeyboardAvoidingView>
    </Modal>
  );
}
