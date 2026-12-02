/**
 * «Lo que pediste», pure: what changed since the person last opened «Avisos»
 * (a closing she has not seen — nothing reopens a blocker), what she has seen
 * now, each request in words, the date of the copy on the phone, and the
 * Avisos card's line, where what waits to be sent always comes first.
 */
import { APP_TIME_ZONE } from '~/config/app';
import { VARIANCE_REASON_LABELS } from '~/features/reports/labels';
import { BlockerStatus } from '~/features/reports/types';
import type { MyBlocker } from '~/features/reports/types';
import { dayAndMonth, timeOfDay } from '~/utils/date';
import { avisosLine } from '../home/casa';
import { OutboxProblemKind } from '../outbox/outbox-controller';
import type { OutboxSnapshot } from '../outbox/outbox-controller';
import { REQUESTS_TEXTS } from './texts';

/** Each request's state when the person last opened «Avisos», by id. */
export type SeenRequests = Readonly<Record<string, BlockerStatus>>;

/** The requests closed since she last looked (all of the closed ones if she never did), newest first as given. */
export function changedSince(
  items: readonly MyBlocker[],
  seen: SeenRequests | null,
): MyBlocker[] {
  return items.filter(
    item =>
      item.status === BlockerStatus.CLOSED &&
      seen?.[item.id] !== BlockerStatus.CLOSED,
  );
}

/** What she has seen, looking at `items`. */
export function seenOf(items: readonly MyBlocker[]): SeenRequests {
  return Object.fromEntries(items.map(item => [item.id, item.status]));
}

function dayOf(instant: string): string {
  return dayAndMonth(instant, APP_TIME_ZONE);
}

/** A request as its row says it: what, about what, and how it stands. */
export function requestLines(item: MyBlocker): {
  title: string;
  detail: string;
  state: string;
} {
  let state = REQUESTS_TEXTS.open(dayOf(item.openedAt));
  if (item.status === BlockerStatus.CLOSED && item.closedAt !== null) {
    state = item.closedByName
      ? REQUESTS_TEXTS.closedBy(dayOf(item.closedAt), item.closedByName)
      : REQUESTS_TEXTS.closed(dayOf(item.closedAt));
  }
  return {
    title: item.description,
    detail: VARIANCE_REASON_LABELS[item.category],
    state,
  };
}

/** «Copia del 2 de diciembre, 10:20 a. m.». */
export function copyLine(fetchedAt: string): string {
  return REQUESTS_TEXTS.copyFrom(
    dayOf(fetchedAt),
    timeOfDay(fetchedAt, APP_TIME_ZONE),
  );
}

/**
 * The Avisos card: a report that needs looking at, sending or kept first (the
 * outbox's line); then the newest request resolved since she last looked;
 * otherwise what the outbox says.
 */
export function avisosCardLine(
  snapshot: OutboxSnapshot,
  changed: readonly MyBlocker[],
): string {
  const outboxBusy =
    snapshot.lastError?.kind === OutboxProblemKind.NEEDS_ATTENTION ||
    snapshot.sendingNow ||
    snapshot.pendingMine > 0;
  const [newest] = changed;
  if (outboxBusy || !newest) return avisosLine(snapshot);
  return REQUESTS_TEXTS.resolved(newest.description);
}
