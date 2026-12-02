/**
 * One pass of the farm-entry record with the server, for the signed-in
 * person: the catalog when it is due, then their facts. The same rules as the
 * outbox's runner (`outbox/runner.ts`):
 *
 * - **Nothing without reason.** No person or no network: nothing is opened or
 *   asked. `onsite.db` is opened only by a pass that has someone to work for;
 *   a failure to open is a skipped pass, never a crash.
 * - **One person per pass.** The person is fixed when it starts. A sign-out or
 *   another person signing in aborts the call in flight within
 *   `SESSION_CHECK_EVERY_MS`, no further call is made, and every call checks
 *   its own token's `sub` (`sentAs`) before it goes out.
 *
 * - **Another account.** A batch answered `cuenta_distinta` keeps those facts
 *   under their owner, and no further fact goes out in this session (token
 *   epoch) of this runtime: one batch per session at most, never a loop.
 *
 * No lease: unlike a report, a fact goes out whole in one idempotent call, so
 * two runtimes sending the same batch cost a repeated answer, never a copy.
 * Within a runtime passes go one at a time (`createCoalescingRunner`).
 */
import { normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { PRESENCE_MAX_AGE_DAYS } from '~/features/presence/rules';
import { createCoalescingRunner } from '~/features/reports/sync-lock';
import type { OnsiteApi, TokenSource } from '../net/api';
import { SESSION_CHECK_EVERY_MS } from '../outbox/runner';
import { catalogDue, refreshCatalog } from './catalog';
import { createPresenceGateway } from './gateway';
import type { PresenceStore } from './presence-store';
import { UploadStop, uploadPresence } from './uploader';
import type { UploadResult } from './uploader';

const LOG_SCOPE = 'presence';

/** The server refuses a fact older than this (`PRESENCE_MAX_AGE_DAYS`): the phone keeps none longer, anyone's. */
export const PRESENCE_EVENT_MAX_AGE_MS = PRESENCE_MAX_AGE_DAYS * 24 * 60 * 60_000;

export enum PresenceSyncSkip {
  NO_OWNER = 'no_owner',
  OFFLINE = 'offline',
  /** `onsite.db` did not open. */
  STORAGE = 'storage',
}

export interface PresenceSyncOutcome {
  /** The person the pass was for; null when there was none. */
  ownerId: string | null;
  skipped: PresenceSyncSkip | null;
  upload: UploadResult | null;
  /** The account does not record entries: no geofences, no more passes this session. */
  forbidden: boolean;
  /** Something passing stopped part of it: worth another pass later. */
  retryLater: boolean;
  /** The server refused a fact for terms not accepted: pause the record, quietly. */
  noTerms: boolean;
}


export interface PresenceSyncDeps {
  /** `onsite.db`'s presence store; throws when it cannot be opened. Called only by a pass that needs it. */
  open: () => PresenceStore;
  api: OnsiteApi;
  tokens: Pick<TokenSource, 'epoch'>;
  /** The signed-in person the record is for, or null. */
  ownerId: () => string | null;
  /** False only when the phone says it has no network. */
  isConnected: () => Promise<boolean | null>;
  /** Makes this phone's id the first time one is needed. */
  newId: () => string;
  now?: () => number;
}

export interface PresenceSync {
  /** One pass: concurrent calls share it; one asked during it runs once more after. Never rejects. */
  run(): Promise<PresenceSyncOutcome>;
}

export function createPresenceSync(deps: PresenceSyncDeps): PresenceSync {
  const now = deps.now ?? Date.now;
  /** The session (token epoch) in which the server said `cuenta_distinta`: nothing more is sent in it. */
  let otherAccountEpoch: number | null = null;

  const skipped = (
    skip: PresenceSyncSkip,
    ownerId: string | null,
  ): PresenceSyncOutcome => ({
    ownerId,
    skipped: skip,
    upload: null,
    forbidden: false,
    retryLater: skip === PresenceSyncSkip.STORAGE,
    noTerms: false,
  });

  async function connected(): Promise<boolean | null> {
    try {
      return await deps.isConnected();
    } catch {
      return null;
    }
  }

  async function forOwner(
    phone: PresenceStore,
    ownerId: string,
  ): Promise<PresenceSyncOutcome> {
    const epoch = deps.tokens.epoch();
    const run = new AbortController();
    const samePerson = () =>
      deps.tokens.epoch() === epoch && deps.ownerId() === ownerId;
    const watch = setInterval(() => {
      if (!samePerson()) run.abort();
    }, SESSION_CHECK_EVERY_MS);
    const stillOn = () => !run.signal.aborted && samePerson();
    const outcome: PresenceSyncOutcome = {
      ownerId,
      skipped: null,
      upload: null,
      forbidden: false,
      retryLater: false,
      noTerms: false,
    };
    try {
      // Housekeeping for the whole phone: a person who never signs in again leaves nothing behind for ever.
      phone.dropOlderThanForEveryone(now() - PRESENCE_EVENT_MAX_AGE_MS);
      const store = phone.forOwner(ownerId);
      const gateway = createPresenceGateway({
        api: deps.api,
        signal: run.signal,
        sentAs: ownerId,
        deviceId: phone.deviceId(deps.newId),
      });
      if (catalogDue(store.catalogMeta(), now())) {
        try {
          await refreshCatalog(store, gateway, now());
        } catch (err) {
          const error = normalizeError(err);
          if (error.code === 'FORBIDDEN') return { ...outcome, forbidden: true };
          logger.error(LOG_SCOPE, error);
          outcome.retryLater = true;
        }
      }
      if (otherAccountEpoch === epoch) return outcome;
      const upload = await uploadPresence({ store, gateway, stillOn });
      if (upload.stoppedBy === UploadStop.OTHER_ACCOUNT) {
        otherAccountEpoch = epoch;
      }
      if (upload.unknownFarm && stillOn()) {
        // A farm the server no longer has: the catalog is asked for again now.
        await refreshCatalog(store, gateway, now()).catch(err =>
          logger.error(LOG_SCOPE, err),
        );
      }
      return {
        ...outcome,
        upload,
        forbidden: upload.stoppedBy === UploadStop.FORBIDDEN,
        retryLater:
          outcome.retryLater || upload.stoppedBy === UploadStop.RETRY_LATER,
        noTerms: upload.noTerms,
      };
    } catch (err) {
      // The store failed mid-pass: the facts are where they were.
      logger.error(LOG_SCOPE, err);
      return { ...outcome, retryLater: true };
    } finally {
      clearInterval(watch);
    }
  }

  async function pass(): Promise<PresenceSyncOutcome> {
    if (!deps.ownerId()) return skipped(PresenceSyncSkip.NO_OWNER, null);
    if ((await connected()) === false) {
      return skipped(PresenceSyncSkip.OFFLINE, deps.ownerId());
    }
    const ownerId = deps.ownerId();
    if (!ownerId) return skipped(PresenceSyncSkip.NO_OWNER, null);
    let phone: PresenceStore;
    try {
      phone = deps.open();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
      return skipped(PresenceSyncSkip.STORAGE, ownerId);
    }
    return forOwner(phone, ownerId);
  }

  return { run: createCoalescingRunner(pass) };
}
