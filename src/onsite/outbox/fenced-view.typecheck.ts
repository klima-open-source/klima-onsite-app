/**
 * Compile-time check, run by `npm run typecheck`: an unfenced view is not a
 * `FencedOutboxView`, so a function that must write under a lease and asks for
 * that type cannot be handed the unfenced one. If the brand is ever removed,
 * the assertion below stops compiling. Types only: nothing here exists at
 * runtime and nothing imports this file.
 */
import type { FencedOutboxView, OutboxOwnerView } from './sqlite-store';

type MustBeTrue<T extends true> = T;

export type UnfencedIsNotFenced = MustBeTrue<
  OutboxOwnerView extends FencedOutboxView ? false : true
>;
export type FencedIsAView = MustBeTrue<
  FencedOutboxView extends OutboxOwnerView ? true : false
>;
