/**
 * What goes with a fact besides the fact: the radius the phone judged by and
 * the signals that let the server tell an honest clock and a real position
 * from a doctored one (the contract's optional `radiusM`, `mocked`,
 * `elapsedMs`, `bootCount`, `autoTime`). None of them is a position.
 *
 * `elapsedMs` is the phone's monotonic clock at the fact's own time, worked
 * out from one snapshot of both clocks taken with the reading
 * (`elapsed - (wall - occurredAt)`): a fact dated before the phone last booted
 * has none.
 */
import type { PresenceFarm } from '~/features/visits/presence';
import { judgedRadiusM } from './catalog';
import type { PresenceEvent } from './tracker';

/** The wall clock and the monotonic clock, read at one instant. */
export interface ClockAnchor {
  wallMs: number;
  elapsedMs: number;
}

/** The signals that came with one reading; null when unknown. */
export interface ReadingEvidence {
  /** The system marked the position as simulated. */
  mocked: boolean | null;
  anchor: ClockAnchor | null;
  bootCount: number | null;
  /** The phone keeps its time automatically. */
  autoTime: boolean | null;
}

/** What is kept and sent with a fact; null when unknown. */
export interface FactEvidence {
  radiusM: number | null;
  mocked: boolean | null;
  elapsedMs: number | null;
  bootCount: number | null;
  autoTime: boolean | null;
}

export type PresenceFact = PresenceEvent & FactEvidence;

function elapsedAt(anchor: ClockAnchor | null, occurredAt: number): number | null {
  if (anchor === null) return null;
  const elapsed = Math.round(anchor.elapsedMs - (anchor.wallMs - occurredAt));
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
}

/** The tracker's events with what goes with them. */
export function factsOf(
  events: readonly PresenceEvent[],
  farms: readonly PresenceFarm[],
  evidence: ReadingEvidence,
): PresenceFact[] {
  return events.map(event => {
    const farm = farms.find(candidate => candidate.id === event.farmId);
    return {
      ...event,
      radiusM: farm ? judgedRadiusM(farm) : null,
      mocked: evidence.mocked,
      elapsedMs: elapsedAt(evidence.anchor, event.occurredAt),
      bootCount:
        evidence.bootCount !== null &&
        Number.isInteger(evidence.bootCount) &&
        evidence.bootCount >= 0
          ? evidence.bootCount
          : null,
      autoTime: evidence.autoTime,
    };
  });
}
