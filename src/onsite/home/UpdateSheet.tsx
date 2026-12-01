import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { Sheet } from '../../ui/Sheet';
import { JORNADA_SPACE, TextRole } from '../../ui/tokens';
import { STORE_URL } from '../config/store';
import { UPDATE_TEXTS } from './texts';

const styles = StyleSheet.create({
  body: { marginBottom: JORNADA_SPACE.lg },
});

/**
 * «Actualiza Klima Onsite», once a day. It is a sheet over the home, never the
 * home: it never replaces a screen, stops a capture or holds back a sending.
 */
export function UpdateSheet(props: {
  open: boolean;
  onClose: () => void;
  onUpdate: () => void;
}): React.JSX.Element {
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={UPDATE_TEXTS.title}
      closeLabel={UPDATE_TEXTS.notNow}
    >
      <View style={styles.body}>
        <JText role={TextRole.BODY}>{UPDATE_TEXTS.body}</JText>
      </View>
      {STORE_URL !== null ? (
        <BigActionButton
          label={UPDATE_TEXTS.update}
          variant={ButtonVariant.FILLED}
          size={ButtonSize.XL}
          onPress={props.onUpdate}
        />
      ) : null}
    </Sheet>
  );
}
