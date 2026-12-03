import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { Sheet } from '../../ui/Sheet';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { DigitsField } from './EntryFields';
import { MAX_PIN_DIGITS } from './pin-rules';
import { CHANGE_PIN_TEXTS } from './texts';
import type { ChangePinController } from './use-change-pin';

const styles = StyleSheet.create({
  scroll: { maxHeight: 420 },
  line: { marginTop: JORNADA_SPACE.md },
  gap: { height: JORNADA_SPACE.md },
});

/** «Cambiar mi PIN», over Mi cuenta: the PIN now and the new one twice, all masked. Only a view of `useChangePin`. */
export function ChangePinSheet(props: {
  open: boolean;
  onClose: () => void;
  controller: ChangePinController;
}): React.JSX.Element {
  const { controller: c } = props;
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={CHANGE_PIN_TEXTS.title}
      closeLabel={CHANGE_PIN_TEXTS.cancel}
    >
      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <DigitsField
          label={CHANGE_PIN_TEXTS.current}
          value={c.form.current}
          onChange={value => c.set('current', value)}
          maxLength={MAX_PIN_DIGITS}
          secret
          problem={c.problems.current}
          editable={!c.busy}
        />
        <DigitsField
          label={CHANGE_PIN_TEXTS.next}
          value={c.form.next}
          onChange={value => c.set('next', value)}
          maxLength={MAX_PIN_DIGITS}
          secret
          problem={c.problems.next}
          editable={!c.busy}
        />
        <DigitsField
          label={CHANGE_PIN_TEXTS.repeat}
          value={c.form.repeat}
          onChange={value => c.set('repeat', value)}
          maxLength={MAX_PIN_DIGITS}
          secret
          problem={c.problems.repeat}
          editable={!c.busy}
        />
        {c.message || c.done ? (
          <View style={styles.line}>
            <JText
              role={TextRole.BODY}
              tone={c.done ? TextTone.SUCCESS : TextTone.DANGER}
              accessibilityLiveRegion="polite"
            >
              {c.done ? CHANGE_PIN_TEXTS.done : c.message}
            </JText>
          </View>
        ) : null}
        <View style={styles.gap} />
        <BigActionButton
          label={CHANGE_PIN_TEXTS.save}
          variant={ButtonVariant.FILLED}
          size={ButtonSize.L}
          busy={c.busy}
          onPress={() => {
            c.submit().catch(() => undefined);
          }}
        />
      </ScrollView>
    </Sheet>
  );
}
