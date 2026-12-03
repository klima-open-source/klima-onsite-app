import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { Sheet } from '../../ui/Sheet';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { DELETE_ACCOUNT_TEXTS } from './texts';
import type { DeleteRequestController } from './use-delete-request';

const styles = StyleSheet.create({
  line: { marginTop: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
});

/**
 * «Eliminar mi cuenta», over Mi cuenta: what happens in plain words, a confirm step, and then the day the request went
 * out. There is no way to cancel from here: the office handles it. Only a view of `useDeleteRequest`.
 */
export function DeleteAccountSheet(props: {
  open: boolean;
  onClose: () => void;
  controller: Pick<
    DeleteRequestController,
    'requestedOn' | 'busy' | 'message' | 'request'
  >;
}): React.JSX.Element {
  const c = props.controller;
  const { requestedOn } = c;
  const sent = requestedOn !== null;
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={DELETE_ACCOUNT_TEXTS.title}
      closeLabel={sent ? DELETE_ACCOUNT_TEXTS.close : DELETE_ACCOUNT_TEXTS.keep}
      closeIsTheAction={sent}
      revealKey={c.message}
    >
      {sent ? (
        <>
          <JText role={TextRole.LABEL} accessibilityLiveRegion="polite">
            {DELETE_ACCOUNT_TEXTS.sent(requestedOn)}
          </JText>
          <View style={styles.line}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {DELETE_ACCOUNT_TEXTS.sentHint}
            </JText>
          </View>
        </>
      ) : (
        <>
          <JText role={TextRole.BODY}>{DELETE_ACCOUNT_TEXTS.whatHappens}</JText>
          <View style={styles.line}>
            <JText role={TextRole.BODY}>{DELETE_ACCOUNT_TEXTS.kept}</JText>
          </View>
          <View style={styles.line}>
            <JText role={TextRole.BODY}>{DELETE_ACCOUNT_TEXTS.meanwhile}</JText>
          </View>
          <View style={styles.line}>
            <JText role={TextRole.BODY}>{DELETE_ACCOUNT_TEXTS.unsent}</JText>
          </View>
          <View style={styles.line}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {DELETE_ACCOUNT_TEXTS.attendance}
            </JText>
          </View>
          {c.message ? (
            <View style={styles.line}>
              <JText
                role={TextRole.BODY}
                tone={TextTone.DANGER}
                accessibilityLiveRegion="polite"
              >
                {c.message}
              </JText>
            </View>
          ) : null}
          <View style={styles.gap} />
          <BigActionButton
            label={
              c.busy
                ? DELETE_ACCOUNT_TEXTS.sending
                : DELETE_ACCOUNT_TEXTS.confirm
            }
            variant={ButtonVariant.DANGER}
            size={ButtonSize.L}
            busy={c.busy}
            onPress={() => {
              c.request().catch(() => undefined);
            }}
          />
        </>
      )}
    </Sheet>
  );
}
