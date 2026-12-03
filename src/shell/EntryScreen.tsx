import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../ui/BigActionButton';
import { Card, CARD_TEXT, CardVariant } from '../ui/Card';
import { JText } from '../ui/JText';
import { ScreenHeader } from '../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../ui/tokens';
import { INVITE_TEXTS } from '../onsite/account/texts';
import { LOOK_ICONS } from '../onsite/look/icons';
import { ENTRY_TEXTS } from './texts';

const LOGO_WIDTH = 78;
const LOGO_HEIGHT = 29;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  // `flexGrow`, not `flex`: on a short screen the content is taller than the viewport and scrolls.
  content: {
    flexGrow: 1,
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: JORNADA_SPACE.lg,
    justifyContent: 'space-between',
  },
  invite: { marginBottom: JORNADA_SPACE.lg },
  // The card has no inner rhythm of its own: the text, the button and the quiet link are spaced here, and the card's
  // padding closes it (the quiet link's own height already leaves air under «Ahora no»).
  inviteAction: { marginTop: JORNADA_SPACE.md },
  inviteQuiet: { marginTop: JORNADA_SPACE.xs, marginBottom: -JORNADA_SPACE.sm },
  logo: { width: LOGO_WIDTH, height: LOGO_HEIGHT, resizeMode: 'contain' },
  doors: { alignSelf: 'stretch', marginTop: JORNADA_SPACE.lg },
  doorsSideBySide: { flexDirection: 'row', alignItems: 'center' },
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
 * Inicio: the home of a phone with no face profile and no session — the
 * worker's home of the prototype. Attendance is the main area, with its one
 * filled button; signing in to report is a quiet link below it. There is no
 * attendance time to show (no profile, no marks), so none is drawn. Nothing
 * loads here, so nothing can fail. In development, a long press on the logo
 * opens the diagnostics.
 */
export function EntryScreen(props: {
  onAttendance: () => void;
  /** «Soy residente, almacenista o SST»: to «Activar mi cuenta». */
  onAccount: () => void;
  /** «Soy de la oficina»: the email sign-in, for the office only. */
  onOffice: () => void;
  /**
   * A gentle, closable invitation to activate an account: only given to a
   * phone that already has an attendance profile. Nothing waits on it.
   */
  invite?: { onActivate: () => void; onDismiss: () => void };
  onLogoLongPress?: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  // Landscape: the two ways side by side, so both are in view without scrolling.
  const landscape = frame.width > frame.height;
  const logo = <Image source={LOOK_ICONS.logo} style={styles.logo} />;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={ENTRY_TEXTS.title}
        subtitle={ENTRY_TEXTS.tagline}
        above={
          props.onLogoLongPress ? (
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
          )
        }
      />
      <ScrollView
        style={styles.screen}
        persistentScrollbar
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom },
        ]}
      >
        <View>
          {props.invite ? (
            <View style={styles.invite}>
              <Card variant={CardVariant.LIME} title={INVITE_TEXTS.title}>
                <JText
                  role={TextRole.BODY}
                  tone={CARD_TEXT[CardVariant.LIME].body}
                >
                  {INVITE_TEXTS.body}
                </JText>
                <View style={styles.inviteAction}>
                  <BigActionButton
                    label={INVITE_TEXTS.activate}
                    variant={ButtonVariant.OUTLINE}
                    size={ButtonSize.L}
                    onPress={props.invite.onActivate}
                  />
                </View>
                <View style={styles.inviteQuiet}>
                  <BigActionButton
                    label={INVITE_TEXTS.notNow}
                    variant={ButtonVariant.QUIET}
                    size={ButtonSize.L}
                    onPress={props.invite.onDismiss}
                  />
                </View>
              </Card>
            </View>
          ) : null}
          <Card
            variant={CardVariant.SKY}
            title={ENTRY_TEXTS.attendanceCardTitle}
          >
            <JText role={TextRole.BODY} tone={CARD_TEXT[CardVariant.SKY].body}>
              {ENTRY_TEXTS.attendanceCardBody}
            </JText>
          </Card>
          <View
            style={[styles.doors, landscape ? styles.doorsSideBySide : null]}
          >
            <View style={landscape ? styles.door : null}>
              <BigActionButton
                label={ENTRY_TEXTS.attendanceTitle}
                sublabel={ENTRY_TEXTS.attendanceSubtitle}
                icon="log-in"
                variant={ButtonVariant.FILLED}
                size={ButtonSize.DOOR}
                soft
                onPress={props.onAttendance}
              />
            </View>
            <View style={landscape ? styles.gapSide : styles.gap} />
            <View style={landscape ? styles.door : null}>
              <BigActionButton
                label={ENTRY_TEXTS.accountTitle}
                sublabel={ENTRY_TEXTS.accountSubtitle}
                variant={ButtonVariant.OUTLINE}
                size={ButtonSize.L}
                onPress={props.onAccount}
              />
            </View>
          </View>
          <BigActionButton
            label={ENTRY_TEXTS.officeTitle}
            variant={ButtonVariant.QUIET}
            size={ButtonSize.L}
            onPress={props.onOffice}
          />
        </View>
        <View style={styles.maker}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {ENTRY_TEXTS.maker}
          </JText>
        </View>
      </ScrollView>
    </View>
  );
}
