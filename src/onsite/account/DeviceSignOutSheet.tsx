import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { logger } from '~/core/logger';
import { isConnected } from '../../platform/net-state';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { Sheet } from '../../ui/Sheet';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { useOutbox } from '../outbox/useOutbox';
import { DEVICE_SIGN_OUT_TEXTS } from './texts';

const styles = StyleSheet.create({
  line: { marginTop: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
});

/** What the sheet shows: only its inputs, so the gallery can draw every state with no outbox behind it. */
export function DeviceSignOutView(props: {
  /** Reports still waiting to be sent; null when they could not be counted. */
  waiting: number | null;
  /** The phone's signal; false hides «Enviar primero». */
  online: boolean | null;
  sendingNow: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onSendFirst: () => void;
}): React.JSX.Element {
  const { waiting } = props;
  return (
    <Sheet
      open
      onClose={props.onClose}
      title={DEVICE_SIGN_OUT_TEXTS.title}
      closeLabel={DEVICE_SIGN_OUT_TEXTS.keep}
    >
      <JText role={TextRole.BODY} tone={TextTone.SOFT}>
        {DEVICE_SIGN_OUT_TEXTS.body}
      </JText>
      <View style={styles.line}>
        <JText role={TextRole.LABEL} accessibilityLiveRegion="polite">
          {waiting === null
            ? DEVICE_SIGN_OUT_TEXTS.unknown
            : waiting === 0
            ? DEVICE_SIGN_OUT_TEXTS.none
            : DEVICE_SIGN_OUT_TEXTS.waiting(waiting)}
        </JText>
      </View>
      <View style={styles.gap} />
      {waiting !== null && waiting > 0 && props.online !== false ? (
        <>
          <BigActionButton
            label={DEVICE_SIGN_OUT_TEXTS.sendFirst}
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            busy={props.sendingNow}
            disabled={props.busy}
            onPress={props.onSendFirst}
          />
          <View style={styles.gap} />
        </>
      ) : null}
      <BigActionButton
        label={
          props.busy
            ? DEVICE_SIGN_OUT_TEXTS.signingOut
            : DEVICE_SIGN_OUT_TEXTS.confirm
        }
        variant={ButtonVariant.DANGER}
        size={ButtonSize.L}
        busy={props.busy}
        onPress={props.onConfirm}
      />
    </Sheet>
  );
}

function OpenSheet(props: {
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const { snapshot, sendNow } = useOutbox();
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    isConnected()
      .then(connected => {
        if (!cancelled) setOnline(connected);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <DeviceSignOutView
      // A 0 before the counts are read is unknown, not none.
      waiting={snapshot.countsKnown ? snapshot.pendingMine : null}
      online={online}
      sendingNow={snapshot.sendingNow}
      busy={props.busy}
      onClose={props.onClose}
      onConfirm={props.onConfirm}
      onSendFirst={() => {
        sendNow().catch(err => logger.error('sign-out', err));
      }}
    />
  );
}

/**
 * Leaving a phone's own account cannot be undone from the phone: there is no
 * password to enter with again, so the person would have to activate and be
 * approved anew, and what she recorded and has not sent stays here without an
 * owner. So it is never one tap: this sheet says it plainly, says how many
 * reports are still waiting, and offers to send them first. Rendered only
 * while open, so the outbox is only read then.
 */
export function useDeviceSignOut(
  signOut: () => Promise<void>,
  /** Only a phone's own account asks; the office's email sessions sign out as they always did. */
  enabled: boolean,
): { request: () => Promise<void>; sheet: React.JSX.Element | null } {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useCallback(async () => {
    if (!enabled) {
      await signOut();
      return;
    }
    setOpen(true);
  }, [enabled, signOut]);
  const confirm = useCallback(() => {
    setBusy(true);
    signOut()
      .catch(err => logger.error('sign-out', err))
      .finally(() => {
        setBusy(false);
        setOpen(false);
      });
  }, [signOut]);
  return {
    request,
    sheet: open ? (
      <OpenSheet
        busy={busy}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        onConfirm={confirm}
      />
    ) : null,
  };
}
