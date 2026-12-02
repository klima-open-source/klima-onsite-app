/**
 * What goes with a fact besides the fact: the radius the phone judged by,
 * whether a departure was seen, and the signals that let the server tell an
 * honest clock and a real position from a doctored one (the contract's
 * optional `radiusM`, `exitObserved`, `mocked`, `elapsedMs`, `bootCount`,
 * `autoTime`). None of them is a position.
 *
 * The signals are those the tracker kept with the reading that set the fact's
 * time (`PresenceEvent.signals`): captured at that reading, never worked out
 * later from the clock of another one.
 */
import type { PresenceFarm } from '~/features/visits/presence';
import { judgedRadiusM } from './catalog';
import type { PresenceEvent } from './tracker';

/** What is kept and sent with a fact; null when unknown. */
export interface FactEvidence {
  radiusM: number | null;
  /** Departures only: the exit was seen (true) or it is the last sighting (false). Null for an arrival. */
  exitObserved: boolean | null;
  mocked: boolean | null;
  elapsedMs: number | null;
  bootCount: number | null;
  autoTime: boolean | null;
}

export type PresenceFact = Omit<PresenceEvent, 'signals' | 'exitObserved'> &
  FactEvidence;

/** The tracker's events as facts to queue. */
export function factsOf(
  events: readonly PresenceEvent[],
  farms: readonly PresenceFarm[],
): PresenceFact[] {
  return events.map(event => {
    const farm = farms.find(candidate => candidate.id === event.farmId);
    const { elapsedMs, bootCount } = event.signals;
    return {
      farmId: event.farmId,
      kind: event.kind,
      occurredAt: event.occurredAt,
      exitObserved: event.exitObserved,
      radiusM: farm ? judgedRadiusM(farm) : null,
      mocked: event.signals.mocked,
      elapsedMs:
        elapsedMs !== null && Number.isFinite(elapsedMs) && elapsedMs >= 0
          ? Math.round(elapsedMs)
          : null,
      bootCount:
        bootCount !== null && Number.isInteger(bootCount) && bootCount >= 0
          ? bootCount
          : null,
      autoTime: event.signals.autoTime,
    };
  });
}
