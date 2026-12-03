/**
 * The card «Inventario» on the storekeeper's home, after the others and before «Foto del día»: what the spoken inventory
 * stands at in one line (a recording waiting for signal, movements to review) and the one action, «Dictar movimientos».
 * It never blocks anything and has no weight over the home's primary action.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { JORNADA_SPACE, TextRole, TextTone } from '../../ui/tokens';
import { InventoryCardState } from './inventory-card';
import type { InventoryCard as InventoryCardModel } from './inventory-card';
import { INVENTORY_TEXTS } from './texts';

const styles = StyleSheet.create({
  line: { marginTop: JORNADA_SPACE.xs },
  action: { marginTop: JORNADA_SPACE.md },
});

/** What a home is given to show the card: its state, and what its action opens. */
export interface InventoryView {
  card: InventoryCardModel;
  onPress: () => void;
}

export function InventoryCard(props: {
  card: InventoryCardModel;
  disabled?: boolean;
  onPress: () => void;
}): React.JSX.Element {
  const { card } = props;
  return (
    <Card
      variant={
        card.state === InventoryCardState.REFUSED
          ? CardVariant.WARN
          : card.state === InventoryCardState.WAITING
          ? CardVariant.SKY
          : CardVariant.PLAIN
      }
      title={INVENTORY_TEXTS.cardTitle}
    >
      <View style={styles.line}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {card.line}
        </JText>
      </View>
      <View style={styles.action}>
        <BigActionButton
          label={INVENTORY_TEXTS.cardAction}
          icon="mic"
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.L}
          soft
          disabled={props.disabled}
          onPress={props.onPress}
        />
      </View>
    </Card>
  );
}
