/**
 * A capture — a voice note, a photo — kept in the outbox the moment it is
 * made, signal or not (spec §5.4). The native twin of the web's `add` in
 * `useVoiceReport` with `startReport`/`addCapture` of `useOutbox`:
 *
 * - **Which report:** the one in progress for the project
 *   (`entryInProgress`), or a new one filed by the instant the capture began
 *   (`newReport(projectId, place, startedAt)`): a recording started at 10:58
 *   and kept at 11:03 is a morning report.
 * - **Whose:** the person signed in when the capture began
 *   (`CaptureContext.ownerId`), never whoever is signed in when it is kept: a
 *   sign-out while recording leaves the recording with its author.
 * - **Order:** the file first (`saveFile`, given `tmpPathFor(…)` exactly as
 *   built, with the media's own type), then the entry — inserted for a new
 *   report (`save`), changed in one transaction for one in progress
 *   (`update`, which must find it) — and only then the outbox is told
 *   (`afterCapture`). An entry never points at a file that was not kept.
 * - **Nothing is lost to a failure.** The phone could not keep it (full, a
 *   file call that did not answer): the capture stays pending, with the web's
 *   words for the screen, and `retry()` uses the same media id, the same
 *   temporary file and the same report. Refused by the rules (the 13th photo,
 *   an empty file): said with the web's words. Either way the file is deleted
 *   only when the person discards it.
 */
import { normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { captureProblem } from '~/features/reports/media';
import { noteCapture, SyncStage } from '~/features/reports/outbox';
import type { OutboxEntry, OutboxMedia } from '~/features/reports/outbox';
import {
  CaptureFailure,
  storageFailureLine,
} from '~/features/reports/report-screen';
import { GeoPointSchema } from '~/features/reports/schemas';
import type { GeoPoint, ReportSubmission } from '~/features/reports/schemas';
import { entryInProgress, newReport } from '~/features/reports/today';
import { MediaKind } from '~/features/reports/types';
import type { OutboxDb } from '../outbox/runner';
import { CAPTURE_TEXTS } from './texts';

const LOG_SCOPE = 'capture';

/** Below this much room, a capture the phone could not keep is told as "no space". */
export const FULL_BELOW_BYTES = 2 * 1024 * 1024;
/** An unsettled file is attached only if its size is the same in two reads this far apart. */
export const SIZE_HOLD_GAP_MS = 1_000;

/** What the phone itself reports when it is full (SQLite, POSIX, iOS). */
const SAYS_NO_SPACE =
  /SQLITE_FULL|disk is full|ENOSPC|no space left|NSFileWriteOutOfSpace/i;

/** Fixed when the capture began: the tap on AUDIO, the camera opening. */
export interface CaptureContext {
  /** Who was signed in then: the report is theirs whoever is signed in later. */
  ownerId: string;
  projectId: string;
  /** Where the phone was, if it knew (T2.9). */
  location: GeoPoint | null;
  startedAt: Date;
}

/** A capture on disk, ready to keep: its file exactly where `tmpPathFor` put it. */
export interface CaptureFile {
  kind: MediaKind;
  mediaId: string;
  tmpPath: string;
  mime: string;
  /** A voice note's length. */
  durationS?: number;
  /**
   * The recorder's native stop never answered: the file may still grow (an
   * MPEG-4 file gets its index last). It is attached only once its size holds
   * across two reads `SIZE_HOLD_GAP_MS` apart; until then it stays pending.
   */
  unsettled?: boolean;
}

/** Why a capture is still pending: what the screen says, and whether «Reintentar» can help. */
export enum PendingReason {
  /** The rules refuse it (the 13th photo, an empty file): the message says why. */
  REFUSED = 'refused',
  /** The phone has no space left. */
  NO_SPACE = 'no_space',
  /** The phone could not keep it, for another reason. */
  NOT_KEPT = 'not_kept',
  /** The file may still be being written (`CaptureFile.unsettled`): «Reintentar» in a moment. */
  STILL_WRITING = 'still_writing',
  /** Its temporary file is gone and nothing was kept: only «Descartar» helps. */
  FILE_MISSING = 'file_missing',
}

/** What «Descartar» did. */
export enum DiscardOutcome {
  /** Its file is deleted (or was already gone). */
  DISCARDED = 'discarded',
  /** A report already holds it (it was kept by another try): nothing deleted; the screen says it was kept. */
  ALREADY_KEPT = 'already_kept',
}

export enum KeepStatus {
  KEPT = 'kept',
  PENDING = 'pending',
}

export interface KeptCapture {
  status: KeepStatus.KEPT;
  reportId: string;
}

/** A capture still on the phone, not yet in the outbox: on screen with «Reintentar». */
export interface PendingCapture {
  status: KeepStatus.PENDING;
  /** Refused by the rules, or the phone could not keep it (full, or another reason). */
  failure: CaptureFailure;
  /** Why, more precisely (always set by the keeper). */
  reason?: PendingReason;
  /** The line for the screen: the web's words where the web has them. */
  message: string;
  capture: CaptureFile;
  /** Tries again: the same media id, temporary file and report. Two taps at once make one try. */
  retry(): Promise<KeepOutcome>;
  /**
   * The person let it go («Descartar»): its file is deleted — unless a report
   * already holds it, and then nothing is (`ALREADY_KEPT`). Takes its turn with
   * every try of the same capture.
   */
  discard(): Promise<DiscardOutcome>;
}

export type KeepOutcome = KeptCapture | PendingCapture;

export interface CaptureKeeper {
  keep(capture: CaptureFile, context: CaptureContext): Promise<KeepOutcome>;
}

export interface CaptureKeeperDeps {
  /** `onsite.db` and the outbox's folder (`openOutboxDb`); throws when it cannot be opened. */
  open: () => Pick<OutboxDb, 'store' | 'files'>;
  /** Tells the outbox a capture was kept: it sends it, or keeps it for when there is signal. */
  afterCapture: () => Promise<void>;
  freeBytes: () => Promise<number | null>;
  now?: () => Date;
}

/** Where a capture is going, decided once and kept for every retry. */
interface Target {
  reportId: string;
  /** The report it starts; null when it joins one in progress. */
  starts: ReportSubmission | null;
  /** The file is in the outbox for this report: a retry only writes the entry. */
  fileKept: boolean;
}

/**
 * The tries in flight, by media id: two keeps of the same capture (a second
 * tap, a screen and its unmount, two keepers) run one after the other, so the
 * second finds the first's work and never moves the same file twice. A lock,
 * not data: media ids are random, an entry lives only while a try runs, and
 * nothing in it is about a person.
 */
const KEEPING = new Map<string, Promise<void>>();

/** What every try of one capture shares: once it is kept or let go, nothing tries again. */
interface Life {
  kept: KeptCapture | null;
  /** «Descartar» was asked (set at once, before its turn comes): no try starts after it. */
  discarding: boolean;
  discarded: boolean;
}

/** `task` after every earlier task on the same media has settled (see `KEEPING`). */
function inTurn<T>(mediaId: string, task: () => Promise<T>): Promise<T> {
  const before = KEEPING.get(mediaId) ?? Promise.resolve();
  const run = before.then(task);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  KEEPING.set(mediaId, settled);
  settled.then(() => {
    if (KEEPING.get(mediaId) === settled) KEEPING.delete(mediaId);
  });
  return run;
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** A reading the server would refuse is dropped rather than sinking the report. */
function validPoint(at: GeoPoint | null): GeoPoint | null {
  return at && GeoPointSchema.safeParse(at).success ? at : null;
}

function mediaOf(capture: CaptureFile, context: CaptureContext): OutboxMedia {
  return {
    id: capture.mediaId,
    kind: capture.kind,
    mime: capture.mime,
    uploaded: false,
    location: validPoint(context.location),
    ...(capture.durationS !== undefined
      ? { durationS: capture.durationS }
      : {}),
  };
}

function saysNoSpace(err: unknown): boolean {
  let at: unknown = err;
  for (let depth = 0; depth < 4 && at instanceof Error; depth += 1) {
    if (SAYS_NO_SPACE.test(at.message)) return true;
    at = at.cause;
  }
  return false;
}

export function createCaptureKeeper(deps: CaptureKeeperDeps): CaptureKeeper {
  const now = deps.now ?? (() => new Date());

  async function storageFailure(
    err: unknown,
  ): Promise<CaptureFailure.STORAGE_FULL | CaptureFailure.STORAGE> {
    let free: number | null = null;
    try {
      free = await deps.freeBytes();
    } catch {
      free = null;
    }
    const full = (free !== null && free < FULL_BELOW_BYTES) || saysNoSpace(err);
    return full ? CaptureFailure.STORAGE_FULL : CaptureFailure.STORAGE;
  }

  /** The report in progress for the project, or a new one from the capture's start. */
  function targetFor(
    entries: readonly OutboxEntry[],
    context: CaptureContext,
  ): Target {
    const report = entryInProgress(entries, context.projectId, now());
    if (report) {
      return { reportId: report.submission.id, starts: null, fileKept: false };
    }
    const starts = newReport(
      context.projectId,
      validPoint(context.location),
      context.startedAt,
    );
    return { reportId: starts.id, starts, fileKept: false };
  }

  function photosIn(entries: readonly OutboxEntry[], reportId: string): number {
    const report = entries.find(entry => entry.submission.id === reportId);
    return (
      report?.media.filter(item => item.kind === MediaKind.PHOTO).length ?? 0
    );
  }

  /** The report that already lists this media, if one does: a capture is kept once. */
  function holderOf(
    entries: readonly OutboxEntry[],
    mediaId: string,
  ): OutboxEntry | undefined {
    return entries.find(entry => entry.media.some(item => item.id === mediaId));
  }

  /** Tells the outbox, never waits for it: a send may take minutes on a weak signal (the web's `void sync()`). */
  function tellOutbox(): void {
    try {
      deps.afterCapture().catch(err => logger.error(LOG_SCOPE, err));
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    }
  }

  /**
   * The file's size; null when it is not in its temporary place (it may be
   * kept already, or gone); undefined when the phone did not say.
   */
  async function sizeOf(
    files: Pick<OutboxDb, 'files'>['files'],
    tmpPath: string,
  ): Promise<number | null | undefined> {
    try {
      return await files.sizeOfUri(tmpPath);
    } catch {
      return undefined;
    }
  }

  /** An unsettled file whose size holds across two reads: it is not being written any more. */
  async function holdsItsSize(
    files: Pick<OutboxDb, 'files'>['files'],
    tmpPath: string,
    first: number | null | undefined,
  ): Promise<boolean> {
    if (typeof first !== 'number' || first <= 0) return false;
    await wait(SIZE_HOLD_GAP_MS);
    return (await sizeOf(files, tmpPath)) === first;
  }

  /** startReport: the entry is inserted, never written over. */
  function newEntry(
    ownerId: string,
    submission: ReportSubmission,
    media: OutboxMedia,
  ): OutboxEntry {
    return {
      ownerId,
      submission,
      media: [media],
      stage: SyncStage.PENDING,
      lastError: null,
      capturing: true,
      lastCaptureAt: now().toISOString(),
      residentText: null,
      needsReview: true,
      review: null,
    };
  }

  function pending(
    failure: CaptureFailure,
    reason: PendingReason,
    message: string,
    capture: CaptureFile,
    context: CaptureContext,
    target: Target | null,
    life: Life,
  ): PendingCapture {
    let trying: Promise<KeepOutcome> | null = null;
    const self: PendingCapture = {
      status: KeepStatus.PENDING,
      failure,
      reason,
      message,
      capture,
      retry() {
        // Settled: kept (by this or another try) or let go. Nothing to try again.
        if (life.kept) return Promise.resolve(life.kept);
        if (life.discarding || life.discarded) return Promise.resolve(self);
        trying =
          trying ??
          inTurn(capture.mediaId, () =>
            // «Descartar» asked while this waited its turn: nothing to try.
            life.discarding || life.discarded
              ? Promise.resolve<KeepOutcome>(self)
              : // A file already kept stays with its report; otherwise the
                // report is found again, as the web's «Reintentar» does.
                tryOnce(
                  capture,
                  context,
                  target?.fileKept ? target : null,
                  life,
                ),
          ).finally(() => {
            trying = null;
          });
        return trying;
      },
      discard() {
        if (!life.kept && !life.discarded) life.discarding = true;
        return inTurn(capture.mediaId, () =>
          discardNow(capture, context, target, life),
        );
      },
    };
    return self;
  }

  /** «Descartar», in its turn: never a file a report lists. */
  async function discardNow(
    capture: CaptureFile,
    context: CaptureContext,
    target: Target | null,
    life: Life,
  ): Promise<DiscardOutcome> {
    if (life.kept) return DiscardOutcome.ALREADY_KEPT;
    if (life.discarded) return DiscardOutcome.DISCARDED;
    try {
      const { store, files } = deps.open();
      const view = store.forOwner(context.ownerId);
      const holder = holderOf(await view.list(), capture.mediaId);
      if (holder) {
        // A report points at it (the same capture was kept again): never deleted.
        life.kept = { status: KeepStatus.KEPT, reportId: holder.submission.id };
        life.discarding = false;
        return DiscardOutcome.ALREADY_KEPT;
      }
      life.discarded = true;
      if (target?.fileKept) {
        // Kept without its entry: the file and its row go together.
        await view.removeBlob(capture.mediaId);
      } else {
        await files.discardTemp(capture.tmpPath);
      }
    } catch (err) {
      // What could not be deleted stays on disk (the folder's sweep, T2.12):
      // for the person it is let go.
      life.discarded = true;
      logger.error(LOG_SCOPE, err);
    }
    return DiscardOutcome.DISCARDED;
  }

  /** One try at a time per media, whichever keeper or screen asks (see `KEEPING`). */
  function attempt(
    capture: CaptureFile,
    context: CaptureContext,
    known: Target | null,
    life: Life,
  ): Promise<KeepOutcome> {
    return inTurn(capture.mediaId, () =>
      tryOnce(capture, context, known, life),
    );
  }

  async function tryOnce(
    capture: CaptureFile,
    context: CaptureContext,
    known: Target | null,
    life: Life,
  ): Promise<KeepOutcome> {
    if (life.kept) return life.kept;
    let target = known;
    /** Its temporary file was not there (and the phone said so): a failure then is a missing file. */
    let tmpMissing = false;
    try {
      const { store, files } = deps.open();
      const view = store.forOwner(context.ownerId);
      const entries = await view.list();
      const holder = holderOf(entries, capture.mediaId);
      if (holder) {
        // Kept already (a second keep of the same capture, a stale retry):
        // no second file, no second media in the report.
        life.kept = { status: KeepStatus.KEPT, reportId: holder.submission.id };
        return life.kept;
      }
      target = target ?? targetFor(entries, context);
      if (!target.fileKept) {
        const size = await sizeOf(files, capture.tmpPath);
        tmpMissing = size === null;
        if (
          capture.unsettled &&
          !(await holdsItsSize(files, capture.tmpPath, size))
        ) {
          // Never stored while it can grow: the stored size must be the final one.
          return pending(
            CaptureFailure.STORAGE,
            PendingReason.STILL_WRITING,
            CAPTURE_TEXTS.stillWriting,
            capture,
            context,
            target,
            life,
          );
        }
        const problem = captureProblem(
          // Not in its temporary place: `saveFile` finds it where a cut save left it, or says so.
          { kind: capture.kind, mime: capture.mime, size: size ?? 1 },
          target.starts ? 0 : photosIn(entries, target.reportId),
        );
        if (problem) {
          return pending(
            CaptureFailure.REFUSED,
            PendingReason.REFUSED,
            problem,
            capture,
            context,
            target,
            life,
          );
        }
        await view.saveFile(
          capture.mediaId,
          target.reportId,
          capture.tmpPath,
          capture.mime,
        );
        target = { ...target, fileKept: true };
      }
      const media = mediaOf(capture, context);
      if (target.starts) {
        await view.save(newEntry(context.ownerId, target.starts, media));
      } else {
        let found = false;
        await view.update(target.reportId, entry => {
          found = true;
          // Checked again inside the transaction: a media is listed once.
          if (entry.media.some(item => item.id === media.id)) return;
          entry.media.push(media);
          noteCapture(entry, now());
        });
        if (!found) {
          // Gone under the capture (it cannot be, short of a bug): the file is
          // this report's, so the report is made again around it.
          await view.save(
            newEntry(
              context.ownerId,
              {
                ...newReport(
                  context.projectId,
                  validPoint(context.location),
                  context.startedAt,
                ),
                id: target.reportId,
              },
              media,
            ),
          );
        }
      }
    } catch (err) {
      logger.error(LOG_SCOPE, normalizeError(err));
      const failure = await storageFailure(err);
      if (failure === CaptureFailure.STORAGE && tmpMissing) {
        return pending(
          failure,
          PendingReason.FILE_MISSING,
          CAPTURE_TEXTS.captureGone,
          capture,
          context,
          target,
          life,
        );
      }
      return pending(
        failure,
        failure === CaptureFailure.STORAGE_FULL
          ? PendingReason.NO_SPACE
          : PendingReason.NOT_KEPT,
        storageFailureLine(failure, null),
        capture,
        context,
        target,
        life,
      );
    }
    life.kept = { status: KeepStatus.KEPT, reportId: target.reportId };
    tellOutbox();
    return life.kept;
  }

  return {
    keep: (capture, context) =>
      attempt(capture, context, null, {
        kept: null,
        discarding: false,
        discarded: false,
      }),
  };
}
