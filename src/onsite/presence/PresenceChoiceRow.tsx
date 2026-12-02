import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { JORNADA_SPACE } from '../../ui/tokens';
import { PresenceChoice } from './presence-controller';
import { PRESENCE_CHOICE_TEXTS as T } from './texts';

const styles = StyleSheet.create({
  /** The same gap as between the cards of the screen. */
  row: { marginBottom: JORNADA_SPACE.md },
});

/** What the row needs: the person's answer and the two ways to change it (`usePresenceChoice`). */
export interface PresenceChoiceRowProps {
  choice: PresenceChoice;
  /** Shows «Antes de empezar» again. */
  onTurnOn: () => void;
  /** Stops the record and removes what it left registered. */
  onTurnOff: () => void;
}

/**
 * «Registro de ingreso a las minigranjas» on «Qué registra la app»: a switch
 * that says the person's answer in words. Nothing for a person the record is
 * not for.
 */
export function PresenceChoiceRow(
  props: PresenceChoiceRowProps,
): React.JSX.Element | null {
  if (props.choice === PresenceChoice.NONE) return null;
  const on = props.choice === PresenceChoice.ON;
  return (
    <View style={styles.row}>
      <MenuRow
        icon="map-pin"
        label={T.label}
        detail={on ? T.on : T.off}
        role={MenuRowRole.SWITCH}
        checked={on}
        onPress={on ? props.onTurnOff : props.onTurnOn}
      />
    </View>
  );
}
