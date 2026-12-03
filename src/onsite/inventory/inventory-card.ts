/**
 * What the card «Inventario» says on the storekeeper's home, from what the phone knows: the recordings this person has
 * waiting to go out, the recordings the server refused for good, and how many movements the server proposed that she
 * has not decided. Never a number nobody gave: while the phone has not heard from the server, nothing is said about
 * what waits to be reviewed.
 */
import { DictationRefusal } from './dictation-verdict';
import { INVENTORY_TEXTS } from './texts';

export enum InventoryCardState {
  /** Nothing in particular: the card offers to dictate. */
  IDLE = 'idle',
  /** Recordings are on the phone, waiting for signal. */
  QUEUED = 'queued',
  /** The server proposed movements that wait for her word. */
  WAITING = 'waiting',
  /** A recording the server refused for good waits for the person to read why and let it go. */
  REFUSED = 'refused',
}

export interface InventoryCard {
  state: InventoryCardState;
  line: string;
}

export interface InventoryCardInput {
  /** Recordings waiting to go out. */
  queued: number;
  /** Movements proposed and not decided; null before the server has been heard from. */
  waiting: number | null;
  /** Why the first refused recording was refused; null when none was. */
  refusal: DictationRefusal | null;
}

export function inventoryCardOf(input: InventoryCardInput): InventoryCard {
  if (input.refusal !== null) {
    return {
      state: InventoryCardState.REFUSED,
      line: INVENTORY_TEXTS.cardRefused,
    };
  }
  if (input.waiting !== null && input.waiting > 0) {
    return {
      state: InventoryCardState.WAITING,
      line: INVENTORY_TEXTS.cardWaiting(input.waiting),
    };
  }
  if (input.queued > 0) {
    return {
      state: InventoryCardState.QUEUED,
      line: INVENTORY_TEXTS.cardQueued(input.queued),
    };
  }
  return { state: InventoryCardState.IDLE, line: INVENTORY_TEXTS.cardLine };
}
