import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { JORNADA_SPACE } from '../../ui/tokens';
import { PresenceChoice } from './presence-controller';
import { PRESENCE_CHOICE_TEXTS as T } from './texts';

const styles = StyleSheet.create({
  /** The same gap as between the cards of the screen. */
  row: { marginBottom: JORNADA_SPACE.md },
  settings: { marginTop: JORNADA_SPACE.sm },
});

/** What the row needs: the person's answer and the two ways to change it (`usePresenceChoice`). */
export interface PresenceChoiceRowProps {
  choice: PresenceChoice;
  /** Shows «Antes de empezar» again. */
  onTurnOn: () => void;
  /** Stops the record and removes what it left registered. */
  onTurnOff: () => void;
  /** The app's page in the phone's settings (only offered when the location permission is gone). */
  onOpenSettings: () => void;
}

const DETAIL: Record<Exclude<PresenceChoice, PresenceChoice.NONE>, string> = {
  [PresenceChoice.ON]: T.on,
  [PresenceChoice.ON_WITHOUT_LOCATION]: T.onWithoutLocation,
  [PresenceChoice.OFF]: T.off,
};

/**
 * «Registro de ingreso a las minigranjas» on «Qué registra la app»: a switch
 * that says the person's answer in words. On without the location permission,
 * it says so and offers the phone's settings as a button of its own under the
 * switch — beside it, a second tap target read as part of the switch and
 * squeezed its words into a narrow column — and the app never asks for the
 * permission from here. Nothing for a person the record is not for.
 */
export function PresenceChoiceRow(
  props: PresenceChoiceRowProps,
): React.JSX.Element | null {
  const { choice } = props;
  if (choice === PresenceChoice.NONE) return null;
  const on = choice !== PresenceChoice.OFF;
  return (
    <View style={styles.row}>
      <MenuRow
        icon="map-pin"
        label={T.label}
        detail={DETAIL[choice]}
        role={MenuRowRole.SWITCH}
        checked={on}
        onPress={on ? props.onTurnOff : props.onTurnOn}
      />
      {choice === PresenceChoice.ON_WITHOUT_LOCATION ? (
        <View style={styles.settings}>
          <BigActionButton
            label={T.openSettings}
            icon="settings"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            onPress={props.onOpenSettings}
          />
        </View>
      ) : null}
    </View>
  );
}
