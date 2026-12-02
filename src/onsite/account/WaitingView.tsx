import React, { useState } from 'react';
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
import { Sheet } from '../../ui/Sheet';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { WaitingKind } from './account-phase';
import { COPIED_TEXTS } from '../home/texts';
import { WAITING_TEXTS } from './texts';
import { WaitingMessage } from './use-waiting';
import type { WaitingController } from './use-waiting';

const BADGE_SIZE = 96;
const BADGE_ICON = 44;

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
  message: { marginTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  firstGap: { height: JORNADA_SPACE.xxl },
});

const LOOK: Record<WaitingKind, { icon: string; title: string; body: string }> =
  {
    [WaitingKind.PENDING]: {
      icon: 'clock',
      title: WAITING_TEXTS.pendingTitle,
      body: WAITING_TEXTS.pendingBody,
    },
    [WaitingKind.APPROVED]: {
      icon: 'check-circle',
      title: WAITING_TEXTS.approvedTitle,
      body: WAITING_TEXTS.approvedBody,
    },
    [WaitingKind.REJECTED]: {
      icon: 'x-circle',
      title: WAITING_TEXTS.rejectedTitle,
      body: WAITING_TEXTS.rejectedBody,
    },
    [WaitingKind.DEACTIVATED]: {
      icon: 'slash',
      title: WAITING_TEXTS.deactivatedTitle,
      body: WAITING_TEXTS.deactivatedBody,
    },
  };

const MESSAGE_LINE: Record<WaitingMessage, string> = {
  [WaitingMessage.NOT_YET]: WAITING_TEXTS.notYet,
  [WaitingMessage.OFFLINE]: WAITING_TEXTS.offline,
  [WaitingMessage.ASK_FAILED]: WAITING_TEXTS.askFailed,
  [WaitingMessage.CANCEL_OFFLINE]: WAITING_TEXTS.cancelOffline,
  [WaitingMessage.CANCEL_FAILED]: WAITING_TEXTS.cancelFailed,
};

/**
 * What an account that has asked for access (or was refused, or lost it) sees
 * instead of a home: what happened, in words that say nothing of any cédula,
 * and always the way to mark attendance, which does not wait for any of this.
 * Only a view of what `useWaiting` holds.
 */
export function WaitingView(props: {
  kind: WaitingKind;
  controller: Pick<
    WaitingController,
    | 'message'
    | 'asking'
    | 'cancelling'
    | 'leaving'
    | 'askAgain'
    | 'cancelRequest'
    | 'leave'
  >;
  onMarkAttendance: () => void;
  /** After a refusal: back to the form, to send again. */
  onSendAgain: () => void;
}): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const [confirming, setConfirming] = useState(false);
  const { kind, controller: c } = props;
  const look = LOOK[kind];
  const mark = (variant: ButtonVariant, size: ButtonSize) => (
    <BigActionButton
      label={WAITING_TEXTS.markAttendance}
      icon="log-in"
      variant={variant}
      size={size}
      onPress={props.onMarkAttendance}
    />
  );
  const ask = (label: string) => (
    <BigActionButton
      label={label}
      variant={ButtonVariant.OUTLINE}
      size={ButtonSize.L}
      busy={c.asking}
      onPress={() => {
        c.askAgain().catch(() => undefined);
      }}
    />
  );
  const gap = <View style={styles.gap} />;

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
          <Feather
            name={look.icon}
            size={BADGE_ICON}
            color={JORNADA_COLORS.marca}
          />
        </View>
        <View style={styles.title}>
          <JText role={TextRole.TITLE_XL} centered accessibilityRole="header">
            {look.title}
          </JText>
        </View>
        <View style={styles.body}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT} centered>
            {look.body}
          </JText>
        </View>
        <View style={styles.firstGap} />
        {kind === WaitingKind.PENDING ? (
          <>
            {mark(ButtonVariant.FILLED, ButtonSize.XL)}
            {gap}
            {ask(WAITING_TEXTS.askAgain)}
          </>
        ) : null}
        {kind === WaitingKind.APPROVED ? (
          <>
            {mark(ButtonVariant.FILLED, ButtonSize.XL)}
            {gap}
            {ask(WAITING_TEXTS.openAccount)}
          </>
        ) : null}
        {kind === WaitingKind.REJECTED ? (
          <>
            <BigActionButton
              label={WAITING_TEXTS.sendAgain}
              variant={ButtonVariant.FILLED}
              size={ButtonSize.XL}
              onPress={props.onSendAgain}
            />
            {gap}
            {mark(ButtonVariant.OUTLINE, ButtonSize.L)}
          </>
        ) : null}
        {kind === WaitingKind.DEACTIVATED ? (
          <>
            {mark(ButtonVariant.FILLED, ButtonSize.XL)}
            {gap}
            <BigActionButton
              label={WAITING_TEXTS.leave}
              variant={ButtonVariant.QUIET}
              size={ButtonSize.L}
              busy={c.leaving}
              onPress={() => {
                c.leave().catch(() => undefined);
              }}
            />
          </>
        ) : null}
        {c.message ? (
          <View style={styles.message}>
            <JText
              role={TextRole.BODY}
              tone={TextTone.SOFT}
              centered
              accessibilityLiveRegion="polite"
            >
              {MESSAGE_LINE[c.message]}
            </JText>
          </View>
        ) : null}
        {kind === WaitingKind.PENDING ? (
          <>
            {gap}
            <BigActionButton
              label={WAITING_TEXTS.cancel}
              variant={ButtonVariant.QUIET}
              size={ButtonSize.L}
              busy={c.cancelling}
              onPress={() => setConfirming(true)}
            />
          </>
        ) : null}
      </ScrollView>
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title={WAITING_TEXTS.cancelTitle}
        closeLabel={WAITING_TEXTS.cancelKeep}
      >
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {WAITING_TEXTS.cancelBody}
        </JText>
        <View style={styles.gap} />
        <BigActionButton
          label={WAITING_TEXTS.cancelConfirm}
          variant={ButtonVariant.DANGER}
          size={ButtonSize.L}
          onPress={() => {
            setConfirming(false);
            c.cancelRequest().catch(() => undefined);
          }}
        />
      </Sheet>
    </View>
  );
}
