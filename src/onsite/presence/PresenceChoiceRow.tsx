import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { PresenceChoice } from './presence-controller';
import { PRESENCE_CHOICE_TEXTS as T } from './texts';

const styles = StyleSheet.create({
  /** The same gap as between the cards of the screen. */
  row: { marginBottom: JORNADA_SPACE.md },
  sentence: { marginTop: JORNADA_SPACE.sm },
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

/** The answer in words, inside the switch's row; without the permission it goes under it (`onWithoutLocation`). */
const DETAIL: Record<PresenceChoice.ON | PresenceChoice.OFF, string> = {
  [PresenceChoice.ON]: T.on,
  [PresenceChoice.OFF]: T.off,
};

/**
 * «Registro de ingreso a las minigranjas» on «Qué registra la app»: a switch
 * that says the person's answer in words. On without the location permission,
 * the switch's row keeps to its title (and its 56 dp), and what that means —
 * a long sentence — goes on its own lines under it, full width, then the
 * phone's settings as a button of its own: beside the switch, a second tap
 * target read as part of it, and the sentence, squeezed its words into a
 * narrow column. The app never asks for the permission from here. Nothing for
 * a person the record is not for.
 */
export function PresenceChoiceRow(
  props: PresenceChoiceRowProps,
): React.JSX.Element | null {
  const { choice } = props;
  if (choice === PresenceChoice.NONE) return null;
  const on = choice !== PresenceChoice.OFF;
  const withoutLocation = choice === PresenceChoice.ON_WITHOUT_LOCATION;
  return (
    <View style={styles.row}>
      <MenuRow
        icon="map-pin"
        label={T.label}
        detail={withoutLocation ? undefined : DETAIL[choice]}
        role={MenuRowRole.SWITCH}
        checked={on}
        onPress={on ? props.onTurnOff : props.onTurnOn}
      />
      {withoutLocation ? (
        <>
          <View style={styles.sentence}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {T.onWithoutLocation}
            </JText>
          </View>
          <View style={styles.settings}>
            <BigActionButton
              label={T.openSettings}
              icon="settings"
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.L}
              onPress={props.onOpenSettings}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}
