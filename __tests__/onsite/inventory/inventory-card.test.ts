/**
 * @jest-environment node
 */
import { DictationRefusal } from '../../../src/onsite/inventory/dictation-verdict';
import {
  InventoryCardState,
  inventoryCardOf,
} from '../../../src/onsite/inventory/inventory-card';
import { INVENTORY_TEXTS } from '../../../src/onsite/inventory/texts';

describe('the card «Inventario»', () => {
  it('offers to dictate when there is nothing else to say', () => {
    expect(inventoryCardOf({ queued: 0, waiting: 0, refusal: null })).toEqual({
      state: InventoryCardState.IDLE,
      line: INVENTORY_TEXTS.cardLine,
    });
  });

  it('says nothing about what waits to be reviewed before the server has been heard from', () => {
    expect(inventoryCardOf({ queued: 0, waiting: null, refusal: null }).state).toBe(InventoryCardState.IDLE);
  });

  it('says how many movements wait for her word', () => {
    expect(inventoryCardOf({ queued: 0, waiting: 3, refusal: null })).toEqual({
      state: InventoryCardState.WAITING,
      line: 'Tienes 3 movimientos por confirmar.',
    });
    expect(inventoryCardOf({ queued: 0, waiting: 1, refusal: null }).line).toBe('Tienes 1 movimiento por confirmar.');
  });

  it('says a recording waits for signal, in the singular and the plural', () => {
    expect(inventoryCardOf({ queued: 1, waiting: null, refusal: null }).line).toBe('1 grabación esperando señal.');
    expect(inventoryCardOf({ queued: 2, waiting: 0, refusal: null }).line).toBe('2 grabaciones esperando señal.');
  });

  it('what waits to be reviewed comes before what waits for signal', () => {
    expect(inventoryCardOf({ queued: 2, waiting: 1, refusal: null }).state).toBe(InventoryCardState.WAITING);
  });

  it('a recording the server refused is said first', () => {
    expect(inventoryCardOf({ queued: 1, waiting: 4, refusal: DictationRefusal.NOT_ALLOWED }).state).toBe(
      InventoryCardState.REFUSED,
    );
  });
});
