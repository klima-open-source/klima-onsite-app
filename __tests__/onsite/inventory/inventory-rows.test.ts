/**
 * @jest-environment node
 */
import {
  AdjustDirection,
  InventoryUnit,
  MovementKind,
} from '~/features/inventory/types';
import {
  confirmationOf,
  editOf,
  editProblemOf,
  EditProblem,
  isSavable,
  missingQuantityCount,
  parseQuantityInput,
  quantityInputOf,
  rowAfter,
} from '../../../src/onsite/inventory/inventory-rows';
import type { ReviewRow } from '../../../src/onsite/inventory/inventory-rows';

const ID = '60000000-0000-4000-8000-000000000001';
const OTHER_ID = '60000000-0000-4000-8000-000000000002';

function row(changes: Partial<ReviewRow> = {}): ReviewRow {
  return {
    id: ID,
    kind: MovementKind.OUT,
    adjustDirection: null,
    itemName: 'paneles',
    itemKey: 'panel',
    quantity: 12,
    unit: InventoryUnit.UNIT,
    unitOther: null,
    place: 'mesa 3',
    note: null,
    ...changes,
  };
}

describe('the quantity a person types', () => {
  it.each([
    ['40', 40],
    ['2,5', 2.5],
    ['1.200', 1200],
    ['1.200,5', 1200.5],
    ['0,5', 0.5],
    [' 12 ', 12],
    ['1000000', 1000000],
  ])('reads %s as %s', (text, value) => {
    expect(parseQuantityInput(text)).toBe(value);
  });

  it.each(['1.5', '2.25', '', ' ', 'doce', '0', '0,0', '-3', '1,0001', '1 000', '12 cajas', '1000001', '1,2,3', 'NaN'])(
    'reads «%s» as no number at all: nothing is guessed (an ambiguous «1.5» is asked, never assumed)',
    text => {
      expect(parseQuantityInput(text)).toBeNull();
    },
  );

  it('puts a number in a field with a decimal comma, and nothing for none', () => {
    expect(quantityInputOf(2.5)).toBe('2,5');
    expect(quantityInputOf(40)).toBe('40');
    expect(quantityInputOf(null)).toBe('');
  });
});

describe('what is shown to review', () => {
  it('counts the rows that still lack their number', () => {
    expect(missingQuantityCount([row(), row({ quantity: null }), row({ quantity: null })])).toBe(2);
  });

  it('a row with no number cannot be saved: it stays so until she types one', () => {
    expect(isSavable(row({ quantity: null }))).toBe(false);
    expect(isSavable(row())).toBe(true);
  });

  it('a unit of its own needs its words, and an adjustment its direction', () => {
    expect(isSavable(row({ unit: InventoryUnit.OTHER, unitOther: null }))).toBe(false);
    expect(isSavable(row({ unit: InventoryUnit.OTHER, unitOther: 'cuñete' }))).toBe(true);
    expect(isSavable(row({ kind: MovementKind.ADJUST, adjustDirection: null }))).toBe(false);
    expect(isSavable(row({ kind: MovementKind.ADJUST, adjustDirection: AdjustDirection.SUBTRACT }))).toBe(true);
  });
});

describe('«Guardar todo»', () => {
  it('sends every row as it is shown, and what was discarded', () => {
    const confirmation = confirmationOf([row(), row({ id: OTHER_ID, quantity: 3, place: null })], [
      '60000000-0000-4000-8000-000000000009',
    ]);

    expect(confirmation).toEqual({
      confirm: [
        expect.objectContaining({ id: ID, quantity: 12, kind: 'salida', place: 'mesa 3' }),
        expect.objectContaining({ id: OTHER_ID, quantity: 3, place: null }),
      ],
      discard: ['60000000-0000-4000-8000-000000000009'],
    });
  });

  it('is nothing while any row it would keep lacks its number: no number is ever sent that she did not give', () => {
    expect(confirmationOf([row(), row({ id: OTHER_ID, quantity: null })], [])).toBeNull();
  });

  it('can be only discards', () => {
    expect(confirmationOf([], [OTHER_ID])).toEqual({ confirm: [], discard: [OTHER_ID] });
  });
});

describe('editing a row', () => {
  it('starts from what is there, a direction offered for an adjustment that has none, and no number made up', () => {
    expect(editOf(row({ quantity: null, place: null }))).toEqual({
      kind: MovementKind.OUT,
      adjustDirection: AdjustDirection.ADD,
      itemName: 'paneles',
      quantityText: '',
      unit: InventoryUnit.UNIT,
      unitOther: '',
      place: '',
    });
  });

  it('applies what she changed: quantity, unit, item, kind and place', () => {
    const edit = {
      kind: MovementKind.RETURN,
      adjustDirection: AdjustDirection.SUBTRACT,
      itemName: '  Cables ',
      quantityText: '2,5',
      unit: InventoryUnit.ROLL,
      unitOther: 'sobrante',
      place: '  ',
    };

    expect(editProblemOf(edit)).toBeNull();
    expect(rowAfter(row(), edit)).toEqual(
      row({
        kind: MovementKind.RETURN,
        adjustDirection: null,
        itemName: 'Cables',
        quantity: 2.5,
        unit: InventoryUnit.ROLL,
        unitOther: null,
        place: null,
      }),
    );
  });

  it('an adjustment keeps its direction, and a unit of its own its words', () => {
    const edit = {
      ...editOf(row()),
      kind: MovementKind.ADJUST,
      adjustDirection: AdjustDirection.SUBTRACT,
      unit: InventoryUnit.OTHER,
      unitOther: ' cuñete ',
    };

    expect(rowAfter(row(), edit)).toMatchObject({
      kind: MovementKind.ADJUST,
      adjustDirection: AdjustDirection.SUBTRACT,
      unit: InventoryUnit.OTHER,
      unitOther: 'cuñete',
    });
  });

  it('says what is missing before it is kept', () => {
    const base = editOf(row());
    expect(editProblemOf({ ...base, itemName: '  ' })).toBe(EditProblem.NEEDS_ITEM);
    expect(editProblemOf({ ...base, quantityText: '' })).toBe(EditProblem.NEEDS_QUANTITY);
    expect(editProblemOf({ ...base, quantityText: 'doce' })).toBe(EditProblem.NEEDS_QUANTITY);
    expect(editProblemOf({ ...base, quantityText: '1.5' })).toBe(EditProblem.AMBIGUOUS_QUANTITY);
    expect(editProblemOf({ ...base, quantityText: '1.200' })).toBeNull();
    expect(editProblemOf({ ...base, unit: InventoryUnit.OTHER, unitOther: ' ' })).toBe(EditProblem.NEEDS_UNIT);
  });
});
