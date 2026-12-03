/** «Guardado»: what was saved and what was thrown away, and the way out. Only what it is given: `InventoryFlow` wires it. */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { Card, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { INVENTORY_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  action: { marginTop: JORNADA_SPACE.lg },
});

export interface SavedViewProps {
  kept: number;
  discarded: number;
  onDone: () => void;
}

export function SavedView(props: SavedViewProps): React.JSX.Element {
  return (
    <View style={styles.screen}>
      <ScreenHeader title={INVENTORY_TEXTS.title} />
      <View style={styles.content}>
        <Card variant={CardVariant.LIME} title={INVENTORY_TEXTS.savedTitle}>
          <JText role={TextRole.BODY} tone={TextTone.DEFAULT}>
            {INVENTORY_TEXTS.saved(props.kept, props.discarded)}
          </JText>
        </Card>
        <View style={styles.action}>
          <BigActionButton
            label={INVENTORY_TEXTS.done}
            icon="check"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            onPress={props.onDone}
          />
        </View>
      </View>
    </View>
  );
}
