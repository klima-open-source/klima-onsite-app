import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { COPIED_TEXTS } from '../home/texts';
import { ClaimantLock } from './claimant-lock';
import { LOCKED_TEXTS } from './texts';

const BADGE_SIZE = 96;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: {
    flexGrow: 1,
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: JORNADA_SPACE.xxl,
    justifyContent: 'center',
  },
  badge: {
    alignSelf: 'center',
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    backgroundColor: JORNADA_COLORS.fondoSuave,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { marginTop: JORNADA_SPACE.xl },
  body: { marginTop: JORNADA_SPACE.md },
  first: { height: JORNADA_SPACE.xxl },
  gap: { height: JORNADA_SPACE.md },
});

/**
 * What anyone but the person who activated a phone's own account sees of it:
 * whose it is and the way to attendance, where that person marks with her
 * face and the account opens by itself. Attendance is never locked: the other
 * person marks her own there, as always. `CHECKING` is not drawn here.
 */
export function LockedView(props: {
  lock: Exclude<ClaimantLock, ClaimantLock.OPEN | ClaimantLock.CHECKING>;
  ownerName: string | null;
  onOpenAttendance: () => void;
  /** Only when nobody can be the owner (her profile is gone, or it is not known): leaving the account (it asks first). */
  onLeave: () => void;
  /** «Reintentar», only when attendance could not be read: the read is made again at once. */
  onRetry?: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const body =
    props.lock === ClaimantLock.OTHER
      ? LOCKED_TEXTS.ofAnother(props.ownerName ?? '')
      : props.lock === ClaimantLock.GONE
      ? LOCKED_TEXTS.gone
      : props.lock === ClaimantLock.UNBOUND
      ? LOCKED_TEXTS.unbound
      : LOCKED_TEXTS.unreadable;
  return (
    <View style={styles.screen}>
      <ScreenHeader title={COPIED_TEXTS.appName} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <View style={styles.badge}>
          <Feather name="lock" size={44} color={JORNADA_COLORS.marca} />
        </View>
        <View style={styles.title}>
          <JText role={TextRole.TITLE_XL} centered accessibilityRole="header">
            {LOCKED_TEXTS.title}
          </JText>
        </View>
        <View style={styles.body}>
          <JText
            role={TextRole.BODY}
            tone={TextTone.SOFT}
            centered
            accessibilityLiveRegion="polite"
          >
            {body}
          </JText>
        </View>
        <View style={styles.first} />
        {props.lock === ClaimantLock.OTHER ? (
          <>
            <BigActionButton
              label={LOCKED_TEXTS.enterWithFace}
              icon="log-in"
              variant={ButtonVariant.FILLED}
              size={ButtonSize.XL}
              onPress={props.onOpenAttendance}
            />
            <View style={styles.gap} />
            <BigActionButton
              label={LOCKED_TEXTS.markAttendance}
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.L}
              onPress={props.onOpenAttendance}
            />
          </>
        ) : (
          <BigActionButton
            label={LOCKED_TEXTS.markAttendance}
            icon="log-in"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            onPress={props.onOpenAttendance}
          />
        )}
        {props.lock === ClaimantLock.UNREADABLE && props.onRetry ? (
          <>
            <View style={styles.gap} />
            <BigActionButton
              label={LOCKED_TEXTS.retry}
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.L}
              onPress={props.onRetry}
            />
          </>
        ) : null}
        {props.lock === ClaimantLock.GONE ||
        props.lock === ClaimantLock.UNBOUND ? (
          <>
            <View style={styles.gap} />
            <BigActionButton
              label={LOCKED_TEXTS.leave}
              variant={ButtonVariant.QUIET}
              size={ButtonSize.L}
              onPress={props.onLeave}
            />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
