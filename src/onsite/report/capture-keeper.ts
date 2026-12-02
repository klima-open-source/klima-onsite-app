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

const LOG_SCOPE = 'capture';

/** Below this much room, a capture the phone could not keep is told as "no space". */
export const FULL_BELOW_BYTES = 2 * 1024 * 1024;

/** What the phone itself reports when it is full (SQLite, POSIX, iOS). */
const NO_SPACE =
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
  /** The line for the screen, in the web's words. */
  message: string;
  capture: CaptureFile;
  /** Tries again: the same media id, temporary file and report. Two taps at once make one try. */
  retry(): Promise<KeepOutcome>;
  /** The person let it go («Descartar»): its file is deleted. */
  discard(): Promise<void>;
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
  discarded: boolean;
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
    if (NO_SPACE.test(at.message)) return true;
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

  /** The file's size, or null when it is not in its temporary place (it may be kept already). */
  async function sizeOf(
    files: Pick<OutboxDb, 'files'>['files'],
    tmpPath: string,
  ): Promise<number | null> {
    try {
      return await files.sizeOfUri(tmpPath);
    } catch {
      return null;
    }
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
      message,
      capture,
      retry() {
        // Settled: kept (by this or another try) or let go. Nothing to try again.
        if (life.kept) return Promise.resolve(life.kept);
        if (life.discarded) return Promise.resolve(self);
        trying =
          trying ??
          // A file already kept stays with its report; otherwise the report is
          // found again, as the web's «Reintentar» does.
          attempt(
            capture,
            context,
            target?.fileKept ? target : null,
            life,
          ).finally(() => {
            trying = null;
          });
        return trying;
      },
      async discard() {
        if (trying) await trying.catch(() => undefined);
        if (life.kept || life.discarded) return;
        try {
          const { store, files } = deps.open();
          const view = store.forOwner(context.ownerId);
          const holder = holderOf(await view.list(), capture.mediaId);
          if (holder) {
            // A report points at it (the same capture was kept again): never deleted.
            life.kept = {
              status: KeepStatus.KEPT,
              reportId: holder.submission.id,
            };
            return;
          }
          life.discarded = true;
          if (target?.fileKept) {
            // Kept without its entry: the file and its row go together.
            await view.removeBlob(capture.mediaId);
          } else {
            await files.discardTemp(capture.tmpPath);
          }
        } catch (err) {
          logger.error(LOG_SCOPE, err);
        }
      },
    };
    return self;
  }

  /** One try at a time per media, whichever keeper or screen asks (see `KEEPING`). */
  function attempt(
    capture: CaptureFile,
    context: CaptureContext,
    known: Target | null,
    life: Life,
  ): Promise<KeepOutcome> {
    const before = KEEPING.get(capture.mediaId) ?? Promise.resolve();
    const run = before.then(() => tryOnce(capture, context, known, life));
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    KEEPING.set(capture.mediaId, settled);
    settled.then(() => {
      if (KEEPING.get(capture.mediaId) === settled) {
        KEEPING.delete(capture.mediaId);
      }
    });
    return run;
  }

  async function tryOnce(
    capture: CaptureFile,
    context: CaptureContext,
    known: Target | null,
    life: Life,
  ): Promise<KeepOutcome> {
    if (life.kept) return life.kept;
    let target = known;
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
        const problem = captureProblem(
          // Not in its temporary place: `saveFile` finds it where a cut save left it, or says so.
          { kind: capture.kind, mime: capture.mime, size: size ?? 1 },
          target.starts ? 0 : photosIn(entries, target.reportId),
        );
        if (problem) {
          return pending(
            CaptureFailure.REFUSED,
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
      return pending(
        failure,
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
      attempt(capture, context, null, { kept: null, discarded: false }),
  };
}
