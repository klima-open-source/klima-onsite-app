/**
 * The farm-entry record on the wire: the two routes of the presence contract
 * (`GET /api/presence/farms`, `POST /api/presence/events`), and the only file
 * that knows their shapes. Everything that comes back is read as `unknown`
 * and narrowed here; what leaves this file is the app's own types.
 *
 * Two things ride on every call, as in the outbox: the run's signal — a run
 * that loses its person stops its request at once — and the person the run is
 * for (`sentAs`): the client checks the token's own `sub` before each send, so
 * one person's facts never go out under another's session.
 *
 * What is sent is the fact and nothing else: which farm, which way, when,
 * from which phone, and the radius the phone judged by. Never a position, an
 * accuracy or a distance.
 */
import { z } from 'zod';
import { AppError } from '~/core/errors';
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules';
import { PresenceOutcome } from '~/features/presence/types';
import type { PresenceKind } from '~/features/presence/types';
import type { PresenceFarm } from '~/features/visits/presence';
import { SUBMIT_REQUEST_TIMEOUT_MS } from '~/features/reports/outbox-timeouts';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';

enum PresenceEndpoint {
  FARMS = '/api/presence/farms',
  EVENTS = '/api/presence/events',
}

enum PresenceHeader {
  IF_NONE_MATCH = 'If-None-Match',
  ETAG = 'etag',
}

/**
 * What the server did with one fact (the shared `PresenceOutcome`), or null
 * for one a newer server says and this app does not know. Every one is final:
 * it takes the fact out of the queue.
 */
export type BatchOutcome = PresenceOutcome | null;

const HTTP_NOT_MODIFIED = 304;
/** Up to a thousand farms on a rural connection. */
const FARMS_REQUEST_TIMEOUT_MS = 60_000;
const EVENTS_REQUEST_TIMEOUT_MS = SUBMIT_REQUEST_TIMEOUT_MS;

const MESSAGE_CATALOG_MALFORMED = 'La lista de minigranjas no es válida.';
const MESSAGE_RESULTS_MALFORMED =
  'La respuesta del registro de ingreso no es válida.';

/** One farm of the catalog. Its name is not read: the record does not need it. */
const FarmSchema = z.object({
  id: z.string().min(1),
  code: z.string(),
  site: z.object({
    latitude: z.number(),
    longitude: z.number(),
  }),
  radiusM: z.number(),
});

const ResultsSchema = z.object({
  results: z.array(
    z.object({ id: z.string().nullable(), outcome: z.string() }),
  ),
});

const OutcomeSchema = z.enum(PresenceOutcome);

export enum CatalogAnswerKind {
  CHANGED = 'changed',
  UNCHANGED = 'unchanged',
}

export type CatalogAnswer =
  | { kind: CatalogAnswerKind.CHANGED; farms: PresenceFarm[]; etag: string | null }
  | { kind: CatalogAnswerKind.UNCHANGED };

/** A queued fact, as it goes out. */
export interface OutgoingPresenceEvent {
  id: string;
  farmId: string;
  kind: PresenceKind;
  /** ISO 8601. */
  occurredAt: string;
  /** The radius of the farm the phone judged by; null when it no longer has the farm. */
  radiusM: number | null;
}

export interface PresenceGateway {
  /** The catalog, asked with the version the phone has (`If-None-Match`). */
  farms(etag: string | null): Promise<CatalogAnswer>;
  /**
   * Sends 1 to `PRESENCE_MAX_EVENTS_PER_REQUEST` facts and gives what the
   * server did with each, in the same order. Throws (retry later, nothing is
   * final) when the call fails or the answer does not line up with what was sent.
   */
  sendEvents(events: readonly OutgoingPresenceEvent[]): Promise<BatchOutcome[]>;
}

export interface PresenceGatewayDeps {
  api: OnsiteApi;
  /** The run's: aborted, it stops the call in flight. */
  signal: AbortSignal;
  /** The person the run is for: no call goes out with a token of anyone else. */
  sentAs: string;
  /** This phone's random id for the app. */
  deviceId: string;
  now?: () => Date;
}

function farmOf(raw: unknown): PresenceFarm | null {
  const parsed = FarmSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { id, code, site, radiusM } = parsed.data;
  return { id, code, site, radiusM };
}

function outcomeOf(wire: string): BatchOutcome {
  const known = OutcomeSchema.safeParse(wire);
  return known.success ? known.data : null;
}

export function createPresenceGateway(
  deps: PresenceGatewayDeps,
): PresenceGateway {
  const { api, deviceId } = deps;
  const now = deps.now ?? (() => new Date());
  const run = { signal: deps.signal, sentAs: deps.sentAs };

  return {
    async farms(etag) {
      const answer = await api.requestRaw<unknown>(PresenceEndpoint.FARMS, {
        method: HttpMethod.GET,
        headers: etag === null ? {} : { [PresenceHeader.IF_NONE_MATCH]: etag },
        timeoutMs: FARMS_REQUEST_TIMEOUT_MS,
        ...run,
      });
      if (answer.status === HTTP_NOT_MODIFIED) {
        return { kind: CatalogAnswerKind.UNCHANGED };
      }
      if (!Array.isArray(answer.body)) {
        throw new AppError('SERVER_ERROR', MESSAGE_CATALOG_MALFORMED);
      }
      // One farm the app cannot read never costs the person the others.
      const farms = answer.body.flatMap(raw => {
        const farm = farmOf(raw);
        return farm ? [farm] : [];
      });
      return {
        kind: CatalogAnswerKind.CHANGED,
        farms,
        etag: answer.headers.get(PresenceHeader.ETAG),
      };
    },

    async sendEvents(events) {
      if (
        events.length === 0 ||
        events.length > PRESENCE_MAX_EVENTS_PER_REQUEST
      ) {
        throw new RangeError(
          `A batch carries 1 to ${PRESENCE_MAX_EVENTS_PER_REQUEST} facts, not ${events.length}.`,
        );
      }
      const raw = await api.request<unknown>(PresenceEndpoint.EVENTS, {
        method: HttpMethod.POST,
        body: {
          clientNow: now().toISOString(),
          events: events.map(event => ({
            id: event.id,
            projectId: event.farmId,
            kind: event.kind,
            occurredAt: event.occurredAt,
            deviceId,
            radiusM: event.radiusM,
          })),
        },
        timeoutMs: EVENTS_REQUEST_TIMEOUT_MS,
        ...run,
      });
      const parsed = ResultsSchema.safeParse(raw);
      // `results[i]` is `events[i]`: an answer of another length cannot be matched up.
      if (!parsed.success || parsed.data.results.length !== events.length) {
        throw new AppError('SERVER_ERROR', MESSAGE_RESULTS_MALFORMED);
      }
      return parsed.data.results.map(result => outcomeOf(result.outcome));
    },
  };
}
