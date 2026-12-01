import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../ui/BigActionButton';
import { JText } from '../ui/JText';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../ui/tokens';
import { ENTRY_TEXTS } from './texts';

const LOGO_SIZE = 96;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: JORNADA_COLORS.fondo,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'space-between',
  },
  brand: { alignItems: 'center', marginTop: JORNADA_SPACE.xxl },
  title: { marginTop: JORNADA_SPACE.lg },
  tagline: { marginTop: JORNADA_SPACE.sm, alignItems: 'center' },
  doors: { alignSelf: 'stretch' },
  gap: { height: JORNADA_SPACE.lg },
  maker: { alignItems: 'center', paddingVertical: JORNADA_SPACE.lg },
});

/**
 * Inicio: only on a phone with no face profile and no session. Two doors,
 * attendance first and filled; nothing loads here, so nothing can fail.
 * In development, a long press on the logo opens the diagnostics.
 */
export function EntryScreen(props: {
  onAttendance: () => void;
  onAccount: () => void;
  onLogoLongPress?: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={styles.brand}>
        <Pressable
          accessibilityRole="image"
          accessibilityLabel={ENTRY_TEXTS.title}
          onLongPress={props.onLogoLongPress}
        >
          <Feather name="sun" size={LOGO_SIZE} color={JORNADA_COLORS.marca} />
        </Pressable>
        <View style={styles.title}>
          <JText role={TextRole.TITLE_XL} accessibilityRole="header">
            {ENTRY_TEXTS.title}
          </JText>
        </View>
        <View style={styles.tagline}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {ENTRY_TEXTS.tagline}
          </JText>
        </View>
      </View>
      <View style={styles.doors}>
        <BigActionButton
          label={ENTRY_TEXTS.attendanceTitle}
          sublabel={ENTRY_TEXTS.attendanceSubtitle}
          icon="log-in"
          variant={ButtonVariant.FILLED}
          size={ButtonSize.DOOR}
          onPress={props.onAttendance}
        />
        <View style={styles.gap} />
        <BigActionButton
          label={ENTRY_TEXTS.accountTitle}
          sublabel={ENTRY_TEXTS.accountSubtitle}
          icon="mail"
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.DOOR}
          onPress={props.onAccount}
        />
      </View>
      <View style={styles.maker}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {ENTRY_TEXTS.maker}
        </JText>
      </View>
    </View>
  );
}
