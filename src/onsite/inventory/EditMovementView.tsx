/**
 * «Editar movimiento»: the quantity, the unit, the item, the kind and where — what a person can set right before she
 * saves. Nothing is kept until «Listo», and «Listo» does not keep a row without its number: it says what is missing.
 * Only what it is given: `InventoryFlow` wires it.
 */
import React from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ITEM_NAME_MAX, PLACE_MAX, UNIT_OTHER_MAX } from '~/features/inventory/rules';
import {
  DIRECTION_LABELS,
  formatQuantity,
  KIND_LABELS,
  unitName,
} from '~/features/inventory/labels';
import { parseQuantity, QuantityReading } from '~/features/inventory/quantity';
import {
  AdjustDirection,
  InventoryUnit,
  MovementKind,
} from '~/features/inventory/types';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_BORDER,
  JORNADA_COLORS,
  JORNADA_RADIUS,
  JORNADA_SPACE,
  JORNADA_TYPE,
  MAX_FONT_SCALE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { ChoiceChips } from './ChoiceChips';
import { EditProblem } from './inventory-rows';
import type { RowEdit } from './inventory-rows';
import { INVENTORY_TEXTS } from './texts';

const FIELD_HEIGHT = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER },
  label: { marginTop: JORNADA_SPACE.lg },
  field: {
    minHeight: FIELD_HEIGHT,
    borderWidth: JORNADA_BORDER.control,
    borderColor: JORNADA_COLORS.tinta,
    borderRadius: JORNADA_RADIUS.campo,
    paddingHorizontal: JORNADA_SPACE.md,
    backgroundColor: JORNADA_COLORS.fondo,
    color: JORNADA_COLORS.tinta,
    fontSize: JORNADA_TYPE[TextRole.BODY_LG].fontSize,
    marginTop: JORNADA_SPACE.xs,
  },
  problem: { marginTop: JORNADA_SPACE.md },
  action: { marginTop: JORNADA_SPACE.lg },
});

/** What cannot be kept yet, in words; an ambiguous number says both ways it could be read. */
function problemLine(problem: EditProblem, quantityText: string): string {
  if (problem === EditProblem.AMBIGUOUS_QUANTITY) {
    const read = parseQuantity(quantityText);
    if (read.reading === QuantityReading.AMBIGUOUS) {
      return INVENTORY_TEXTS.editAmbiguousQuantity(
        formatQuantity(read.decimal),
        formatQuantity(read.thousands),
      );
    }
  }
  return PROBLEM_LINES[problem];
}

const PROBLEM_LINES: Record<EditProblem, string> = {
  [EditProblem.AMBIGUOUS_QUANTITY]: INVENTORY_TEXTS.editNeedsQuantity,
  [EditProblem.NEEDS_ITEM]: INVENTORY_TEXTS.editNeedsItem,
  [EditProblem.NEEDS_QUANTITY]: INVENTORY_TEXTS.editNeedsQuantity,
  [EditProblem.NEEDS_UNIT]: INVENTORY_TEXTS.editNeedsUnit,
};

const KIND_OPTIONS = Object.values(MovementKind).map(value => ({
  value,
  label: KIND_LABELS[value],
}));
const DIRECTION_OPTIONS = Object.values(AdjustDirection).map(value => ({
  value,
  label: DIRECTION_LABELS[value],
}));
const UNIT_OPTIONS = Object.values(InventoryUnit).map(value => ({
  value,
  label: value === InventoryUnit.OTHER ? 'otra' : unitName(value, null),
}));

export interface EditMovementViewProps {
  edit: RowEdit;
  /** What cannot be kept yet, shown after the person tried; null when nothing is wrong. */
  problem: EditProblem | null;
  onChange: (changes: Partial<RowEdit>) => void;
  onDone: () => void;
  onCancel: () => void;
}

export const EDIT_QUANTITY_TEST_ID = 'inventory-edit-quantity';

export function EditMovementView(
  props: EditMovementViewProps,
): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { edit } = props;
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={INVENTORY_TEXTS.editTitle}
        back={{ label: INVENTORY_TEXTS.cancel, onPress: props.onCancel }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{INVENTORY_TEXTS.kindLabel}</JText>
        </View>
        <ChoiceChips
          label={INVENTORY_TEXTS.kindLabel}
          options={KIND_OPTIONS}
          value={edit.kind}
          onChange={kind => props.onChange({ kind })}
        />
        {edit.kind === MovementKind.ADJUST ? (
          <>
            <View style={styles.label}>
              <JText role={TextRole.LABEL}>
                {INVENTORY_TEXTS.directionLabel}
              </JText>
            </View>
            <ChoiceChips
              label={INVENTORY_TEXTS.directionLabel}
              options={DIRECTION_OPTIONS}
              value={edit.adjustDirection}
              onChange={adjustDirection => props.onChange({ adjustDirection })}
            />
          </>
        ) : null}

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{INVENTORY_TEXTS.quantityLabel}</JText>
        </View>
        <TextInput
          testID={EDIT_QUANTITY_TEST_ID}
          accessibilityLabel={INVENTORY_TEXTS.quantityLabel}
          value={edit.quantityText}
          onChangeText={quantityText => props.onChange({ quantityText })}
          placeholder={INVENTORY_TEXTS.quantityPlaceholder}
          placeholderTextColor={JORNADA_COLORS.tintaSuave}
          keyboardType="decimal-pad"
          maxLength={12}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.field}
        />

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{INVENTORY_TEXTS.unitLabel}</JText>
        </View>
        <ChoiceChips
          label={INVENTORY_TEXTS.unitLabel}
          options={UNIT_OPTIONS}
          value={edit.unit}
          onChange={unit => props.onChange({ unit })}
        />
        {edit.unit === InventoryUnit.OTHER ? (
          <>
            <View style={styles.label}>
              <JText role={TextRole.LABEL}>
                {INVENTORY_TEXTS.unitOtherLabel}
              </JText>
            </View>
            <TextInput
              accessibilityLabel={INVENTORY_TEXTS.unitOtherLabel}
              value={edit.unitOther}
              onChangeText={unitOther => props.onChange({ unitOther })}
              maxLength={UNIT_OTHER_MAX}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={styles.field}
            />
          </>
        ) : null}

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{INVENTORY_TEXTS.itemLabel}</JText>
        </View>
        <TextInput
          accessibilityLabel={INVENTORY_TEXTS.itemLabel}
          value={edit.itemName}
          onChangeText={itemName => props.onChange({ itemName })}
          maxLength={ITEM_NAME_MAX}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.field}
        />

        <View style={styles.label}>
          <JText role={TextRole.LABEL}>{INVENTORY_TEXTS.placeLabel}</JText>
        </View>
        <TextInput
          accessibilityLabel={INVENTORY_TEXTS.placeLabel}
          value={edit.place}
          onChangeText={place => props.onChange({ place })}
          placeholder={INVENTORY_TEXTS.placePlaceholder}
          placeholderTextColor={JORNADA_COLORS.tintaSuave}
          maxLength={PLACE_MAX}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={styles.field}
        />

        {props.problem ? (
          <View style={styles.problem}>
            <JText role={TextRole.BODY} tone={TextTone.WARNING}>
              {problemLine(props.problem, edit.quantityText)}
            </JText>
          </View>
        ) : null}
        <View style={styles.action}>
          <BigActionButton
            label={INVENTORY_TEXTS.done}
            icon="check"
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            onPress={props.onDone}
          />
        </View>
      </ScrollView>
    </View>
  );
}
