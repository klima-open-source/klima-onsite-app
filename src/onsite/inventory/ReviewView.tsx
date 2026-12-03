/**
 * «Esto fue lo que entendí»: each movement the server proposed as a row — the kind in words, the quantity with its unit,
 * the item, where it went or came from — and, for each, «Editar» and «Descartar». «Guardar todo» saves what is shown. A
 * row with no number says so and holds «Guardar todo» back: the number is the person's to type, never filled in for her.
 * Only what it is given: `InventoryFlow` wires it.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kindLine, quantityLabel } from '~/features/inventory/labels';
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
import { missingQuantityCount } from './inventory-rows';
import type { ReviewRow } from './inventory-rows';
import { INVENTORY_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  line: { marginTop: JORNADA_SPACE.xs },
  actions: { flexDirection: 'row', marginTop: JORNADA_SPACE.md },
  half: { flex: 1 },
  between: { width: JORNADA_SPACE.md },
  save: { marginTop: JORNADA_SPACE.lg },
});

export interface ReviewViewProps {
  rows: readonly ReviewRow[];
  /** Rows thrown away so far, for the button that closes the review. */
  discarded: number;
  saving: boolean;
  /** What is wrong, in words; null when nothing is. */
  problem: string | null;
  onSaveAll: () => void;
  onEdit: (id: string) => void;
  onDiscard: (id: string) => void;
  onBack: () => void;
}

function ReviewRowCard(props: {
  row: ReviewRow;
  disabled: boolean;
  onEdit: () => void;
  onDiscard: () => void;
}): React.JSX.Element {
  const { row } = props;
  const missing = row.quantity === null;
  return (
    <Card
      variant={missing ? CardVariant.WARN : CardVariant.PLAIN}
      title={kindLine(row.kind, row.adjustDirection)}
    >
      <View style={styles.line}>
        <JText
          role={TextRole.TITLE}
          tone={missing ? TextTone.WARNING : TextTone.DEFAULT}
        >
          {missing
            ? INVENTORY_TEXTS.missingQuantity
            : quantityLabel(row.quantity, row.unit, row.unitOther)}
        </JText>
      </View>
      <View style={styles.line}>
        <JText role={TextRole.BODY_LG}>{row.itemName}</JText>
      </View>
      {row.place ? (
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {row.place}
          </JText>
        </View>
      ) : null}
      <View style={styles.actions}>
        <View style={styles.half}>
          <BigActionButton
            label={INVENTORY_TEXTS.edit}
            icon="edit-2"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            disabled={props.disabled}
            singleLine
            onPress={props.onEdit}
          />
        </View>
        <View style={styles.between} />
        <View style={styles.half}>
          <BigActionButton
            label={INVENTORY_TEXTS.discard}
            icon="trash-2"
            variant={ButtonVariant.OUTLINE}
            size={ButtonSize.L}
            disabled={props.disabled}
            singleLine
            onPress={props.onDiscard}
          />
        </View>
      </View>
    </Card>
  );
}

export function ReviewView(props: ReviewViewProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const missing = missingQuantityCount(props.rows);
  const nothingToSave = props.rows.length === 0;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={INVENTORY_TEXTS.reviewTitle}
        subtitle={INVENTORY_TEXTS.reviewHint}
        back={{ label: INVENTORY_TEXTS.back, onPress: props.onBack }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        {props.rows.map(row => (
          <React.Fragment key={row.id}>
            <ReviewRowCard
              row={row}
              disabled={props.saving}
              onEdit={() => props.onEdit(row.id)}
              onDiscard={() => props.onDiscard(row.id)}
            />
            <View style={styles.gap} />
          </React.Fragment>
        ))}
        {nothingToSave ? (
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {INVENTORY_TEXTS.noneLeft}
          </JText>
        ) : null}
        {missing > 0 ? (
          <JText role={TextRole.BODY} tone={TextTone.WARNING}>
            {INVENTORY_TEXTS.missingSome(missing)}
          </JText>
        ) : null}
        {props.problem ? (
          <JText role={TextRole.BODY} tone={TextTone.WARNING}>
            {props.problem}
          </JText>
        ) : null}
        <View style={styles.save}>
          <BigActionButton
            label={
              props.saving
                ? INVENTORY_TEXTS.savingAll
                : nothingToSave
                ? INVENTORY_TEXTS.done
                : INVENTORY_TEXTS.saveAll
            }
            icon="check"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            busy={props.saving}
            disabled={
              props.saving ||
              missing > 0 ||
              (nothingToSave && props.discarded === 0)
            }
            onPress={props.onSaveAll}
          />
        </View>
      </ScrollView>
    </View>
  );
}
