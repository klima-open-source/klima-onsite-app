import React from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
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
const LOGO_SIZE_LANDSCAPE = 48;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  // `flexGrow`, not `flex`: on a short screen the content is taller than the viewport and scrolls.
  content: {
    flexGrow: 1,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'space-between',
  },
  brand: { alignItems: 'center', marginTop: JORNADA_SPACE.xxl },
  brandCompact: { alignItems: 'center', marginTop: JORNADA_SPACE.sm },
  title: { marginTop: JORNADA_SPACE.lg },
  tagline: { marginTop: JORNADA_SPACE.sm, alignItems: 'center' },
  doors: { alignSelf: 'stretch' },
  doorsSideBySide: { flexDirection: 'row' },
  door: { flex: 1 },
  gap: { height: JORNADA_SPACE.lg },
  gapSide: { width: JORNADA_SPACE.lg },
  maker: { alignItems: 'center', paddingVertical: JORNADA_SPACE.lg },
});

export const LOGO_TEST_ID = 'entry-logo';

/** The logo is decoration: the header text beside it carries the name, so a screen reader reads it once. */
const DECORATIVE = {
  accessible: false,
  importantForAccessibility: 'no-hide-descendants',
  accessibilityElementsHidden: true,
} as const;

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
  const frame = useSafeAreaFrame();
  // Landscape: the doors side by side and a smaller logo, so both are in view without scrolling.
  const landscape = frame.width > frame.height;
  const logo = (
    <Feather
      name="sun"
      size={landscape ? LOGO_SIZE_LANDSCAPE : LOGO_SIZE}
      color={JORNADA_COLORS.marca}
    />
  );
  return (
    <ScrollView
      style={styles.screen}
      persistentScrollbar
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={landscape ? styles.brandCompact : styles.brand}>
        {props.onLogoLongPress ? (
          // Not a control: out of the focus order, or Android paints its grey
          // focus square on it once the phone leaves touch mode (a key, then a rotation).
          <Pressable
            testID={LOGO_TEST_ID}
            {...DECORATIVE}
            focusable={false}
            onLongPress={props.onLogoLongPress}
          >
            {logo}
          </Pressable>
        ) : (
          <View testID={LOGO_TEST_ID} {...DECORATIVE}>
            {logo}
          </View>
        )}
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
      <View style={[styles.doors, landscape ? styles.doorsSideBySide : null]}>
        <View style={landscape ? styles.door : null}>
          <BigActionButton
            label={ENTRY_TEXTS.attendanceTitle}
            sublabel={ENTRY_TEXTS.attendanceSubtitle}
            icon="log-in"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.DOOR}
            onPress={props.onAttendance}
          />
        </View>
        <View style={landscape ? styles.gapSide : styles.gap} />
        <View style={landscape ? styles.door : null}>
          <BigActionButton
            label={ENTRY_TEXTS.accountTitle}
            sublabel={ENTRY_TEXTS.accountSubtitle}
            icon="mail"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.DOOR}
            onPress={props.onAccount}
          />
        </View>
      </View>
      <View style={styles.maker}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {ENTRY_TEXTS.maker}
        </JText>
      </View>
    </ScrollView>
  );
}
