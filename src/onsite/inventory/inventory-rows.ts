/**
 * What the person does to the movements she is shown before she saves them, as pure decisions: a row is the movement as
 * the server proposed it, with what she edited. Nothing here invents a number: a row with no quantity stays without one
 * until she types it, and cannot be saved before.
 */
import { parseQuantity, QuantityReading } from '~/features/inventory/quantity';
import type { Confirmation } from '~/features/inventory/schemas';
import { ConfirmedMovementSchema } from '~/features/inventory/schemas';
import {
  AdjustDirection,
  InventoryUnit,
  MovementKind,
} from '~/features/inventory/types';
import type { MovementFields } from '~/features/inventory/types';

/** A movement under review: its fields and its id. */
export interface ReviewRow extends MovementFields {
  id: string;
}

/**
 * The number typed, or null when it is not one way to read a positive number (`parseQuantity`, the Colombian
 * convention: comma for decimals, dot for thousands). «1.5» is null too: it is ambiguous, and never read silently.
 */
export function parseQuantityInput(text: string): number | null {
  const read = parseQuantity(text);
  return read.reading === QuantityReading.OK ? read.value : null;
}

/** The number as it is put in a field to edit: a decimal comma, nothing for none. */
export function quantityInputOf(quantity: number | null): string {
  return quantity === null ? '' : String(quantity).replace('.', ',');
}

/** How many rows still lack their number. */
export function missingQuantityCount(rows: readonly ReviewRow[]): number {
  return rows.filter(row => row.quantity === null).length;
}

/** What the server must be told for a row: the whole movement as she left it. */
function confirmedOf(row: ReviewRow): unknown {
  return {
    id: row.id,
    kind: row.kind,
    adjustDirection: row.adjustDirection,
    itemName: row.itemName,
    quantity: row.quantity ?? undefined,
    unit: row.unit,
    unitOther: row.unitOther,
    place: row.place,
  };
}

/** Whether the row can be saved as it is: the server's own rule, so the phone never sends what it will refuse. */
export function isSavable(row: ReviewRow): boolean {
  return ConfirmedMovementSchema.safeParse(confirmedOf(row)).success;
}

/** «Guardar todo»: every row kept, in the order shown, and the ones thrown away. Null while any kept row cannot be saved. */
export function confirmationOf(
  rows: readonly ReviewRow[],
  discarded: readonly string[],
): Confirmation | null {
  const confirm: Confirmation['confirm'] = [];
  for (const row of rows) {
    const parsed = ConfirmedMovementSchema.safeParse(confirmedOf(row));
    if (!parsed.success) return null;
    confirm.push(parsed.data);
  }
  return { confirm, discard: [...discarded] };
}

/** What she edits in a row. */
export interface RowEdit {
  kind: MovementKind;
  adjustDirection: AdjustDirection;
  itemName: string;
  quantityText: string;
  unit: InventoryUnit;
  unitOther: string;
  place: string;
}

/** A row as the editor starts: what is there, and a direction for an adjustment that has none yet. */
export function editOf(row: ReviewRow): RowEdit {
  return {
    kind: row.kind,
    adjustDirection: row.adjustDirection ?? AdjustDirection.ADD,
    itemName: row.itemName,
    quantityText: quantityInputOf(row.quantity),
    unit: row.unit,
    unitOther: row.unitOther ?? '',
    place: row.place ?? '',
  };
}

/** Why an edit cannot be kept, as a closed set the screen has words for; null when it can. */
export enum EditProblem {
  NEEDS_ITEM = 'needs_item',
  NEEDS_QUANTITY = 'needs_quantity',
  /** «1.5»: a decimal point or a thousands mark? She is asked, never assumed. */
  AMBIGUOUS_QUANTITY = 'ambiguous_quantity',
  NEEDS_UNIT = 'needs_unit',
}

export function editProblemOf(edit: RowEdit): EditProblem | null {
  if (edit.itemName.trim() === '') return EditProblem.NEEDS_ITEM;
  const read = parseQuantity(edit.quantityText);
  if (read.reading === QuantityReading.AMBIGUOUS) {
    return EditProblem.AMBIGUOUS_QUANTITY;
  }
  if (read.reading === QuantityReading.INVALID) {
    return EditProblem.NEEDS_QUANTITY;
  }
  if (edit.unit === InventoryUnit.OTHER && edit.unitOther.trim() === '') {
    return EditProblem.NEEDS_UNIT;
  }
  return null;
}

/** The row after an edit that has no problem. The item's key is the server's to make: the phone does not. */
export function rowAfter(row: ReviewRow, edit: RowEdit): ReviewRow {
  return {
    ...row,
    kind: edit.kind,
    adjustDirection:
      edit.kind === MovementKind.ADJUST ? edit.adjustDirection : null,
    itemName: edit.itemName.trim(),
    quantity: parseQuantityInput(edit.quantityText),
    unit: edit.unit,
    unitOther:
      edit.unit === InventoryUnit.OTHER ? edit.unitOther.trim() : null,
    place: edit.place.trim() === '' ? null : edit.place.trim(),
  };
}
