/**
 * How the outbox reaches Klima from the phone: the four calls that send one
 * report (`ReportsGateway`), over the native client (`net/api.ts`: bearer
 * token, one renewal then one replay, a deadline every call keeps even if the
 * platform never settles it). The browser's twin is
 * `web/app/features/reports/services/outbox-gateway.ts`; what a failure means
 * for the report stays in the shared logic (`syncOutbox`).
 *
 * Two things ride on every call: the run's signal — a run that loses its lease
 * or its person stops its request at once — and the person the run sends for:
 * the client reads the token's own `sub` before each send, so a report never
 * goes out under someone else's session (a phone is shared).
 *
 * A photo or voice note goes as a file on disk (`{ uri, type, name }`), which
 * React Native's networking reads at send time, so the same body can be sent
 * again after a renewal. A file the phone cannot read is "retry later"
 * (`UNKNOWN`), never a refusal: `BAD_REQUEST` would leave it out of the report
 * for good.
 */
import { z } from 'zod';
import { AppError, normalizeError } from '~/core/errors';
import { ChecklistItem } from '~/features/reports/checklist';
import {
  ReportsEndpoint,
  reportMediaPath,
  reportPublishPath,
  reportReviewPath,
} from '~/features/reports/endpoints';
import { mediaExtension } from '~/features/reports/media';
import type { ReportsGateway } from '~/features/reports/outbox';
import {
  PUBLISH_REQUEST_TIMEOUT_MS,
  REVIEW_REQUEST_TIMEOUT_MS,
  SUBMIT_REQUEST_TIMEOUT_MS,
  uploadTimeoutMs,
} from '~/features/reports/outbox-timeouts';
import type { ReviewOutcome } from '~/features/reports/review';
import { ReviewStatus } from '~/features/reports/review';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';
import type { NativeFile } from './sqlite-store';
import { OUTBOX_COPIED_TEXTS } from './texts';

/** The fields of the upload, as `web/server/api/reports/[id]/media.post.ts` reads them. */
enum MediaField {
  ID = 'id',
  KIND = 'kind',
  LOCATION = 'location',
  FILE = 'file',
}

/** A type no report accepts still goes, named so; the server refuses it and the resident is told. */
const UNKNOWN_EXTENSION = 'bin';

const MESSAGE_FILE_UNREADABLE =
  'El teléfono no pudo leer el archivo. Se intenta de nuevo.';
const MESSAGE_REVIEW_MALFORMED = 'La respuesta de la revisión no es válida.';

/**
 * The review as the server answers it (`buildReviewOutcome`). There is no
 * shared schema for it: its shape is checked (a malformed answer is a server
 * error); its values are read leniently, because a newer server may add a
 * status or a point this app does not know (see `reviewOf`). The keys kept
 * only for the web's old cached app are taken when well formed, else empty.
 */
const ReviewAnswerSchema = z.object({
  status: z.string(),
  covered: z.array(z.string()),
  missing: z.array(z.string()),
  inaudible: z.boolean(),
  prompt: z.string().nullable().catch(null),
  summary: z.array(z.string()).catch([]),
  plan: z.array(z.string()).catch([]),
  tomorrowPlan: z.array(z.string()).catch([]),
  unusablePhotoIds: z.array(z.string()).catch([]),
});
const ReviewStatusSchema = z.enum(ReviewStatus);
const ChecklistItemsSchema = z.array(z.enum(ChecklistItem));

/**
 * What the screen may show of an answer: as it came when every value is one
 * this app knows; otherwise "review unavailable", with no marks — a newer
 * server never breaks an older app, and a point it cannot name is never shown
 * as said or missing.
 */
function reviewOf(answer: z.infer<typeof ReviewAnswerSchema>): ReviewOutcome {
  const status = ReviewStatusSchema.safeParse(answer.status);
  const covered = ChecklistItemsSchema.safeParse(answer.covered);
  const missing = ChecklistItemsSchema.safeParse(answer.missing);
  if (status.success && covered.success && missing.success) {
    return {
      ...answer,
      status: status.data,
      covered: covered.data,
      missing: missing.data,
    };
  }
  return {
    ...answer,
    status: ReviewStatus.UNAVAILABLE,
    covered: [],
    missing: [],
  };
}

export interface NativeGatewayDeps {
  api: OnsiteApi;
  /** The size of the file an upload reads from `uri` (`OnsiteFiles.sizeOfUri`); null when it is not there. */
  sizeOfUri: (uri: string) => Promise<number | null>;
  /** The run's: aborted, it stops the call in flight (it fails as NETWORK: retry later). */
  signal: AbortSignal;
  /** The person the run sends for: no call goes out with a token of anyone else. */
  sentAs: string;
}

function unreadableFile(): AppError {
  // No cause: a file system error names the path, and errors end up in logs.
  return new AppError('UNKNOWN', MESSAGE_FILE_UNREADABLE);
}

export function createNativeGateway(
  deps: NativeGatewayDeps,
): ReportsGateway<NativeFile> {
  const { api } = deps;
  const run = { signal: deps.signal, sentAs: deps.sentAs };

  /** Whether the file is there, whole, where the upload reads it. Not knowing counts as no. */
  async function isWhole(file: NativeFile): Promise<boolean> {
    try {
      return (await deps.sizeOfUri(file.uri)) === file.size;
    } catch {
      return false;
    }
  }

  return {
    async submit(submission) {
      // What time the phone thinks it is as it sends: the server corrects a
      // capture time written by a wrong clock with it. Not saved with the entry.
      await api.request(ReportsEndpoint.REPORTS, {
        method: HttpMethod.POST,
        body: { ...submission, clientNow: new Date().toISOString() },
        timeoutMs: SUBMIT_REQUEST_TIMEOUT_MS,
        ...run,
      });
    },

    async uploadMedia(reportId, media, file) {
      // Checked here, not only when the store read it: a file that vanished
      // would otherwise go as an empty part, and its refusal would cost the
      // resident the file for good.
      if (!(await isWhole(file))) throw unreadableFile();
      const extension =
        mediaExtension(media.kind, file.mime) ?? UNKNOWN_EXTENSION;
      const form = new FormData();
      form.append(MediaField.ID, media.id);
      form.append(MediaField.KIND, media.kind);
      if (media.location) {
        form.append(MediaField.LOCATION, JSON.stringify(media.location));
      }
      form.append(MediaField.FILE, {
        uri: file.uri,
        type: file.mime,
        name: `${media.id}.${extension}`,
      });
      try {
        await api.request(reportMediaPath(reportId), {
          method: HttpMethod.POST,
          body: form,
          timeoutMs: uploadTimeoutMs(file.size),
          ...run,
        });
      } catch (err) {
        const error = normalizeError(err);
        // A refusal of a file the phone could not read is about the phone,
        // not the file: tried again later, never left out.
        if (error.code === 'BAD_REQUEST' && !(await isWhole(file))) {
          throw unreadableFile();
        }
        throw error;
      }
    },

    async review(reportId, residentText): Promise<ReviewOutcome> {
      const raw = await api.request<unknown>(reportReviewPath(reportId), {
        method: HttpMethod.POST,
        body: { residentText },
        timeoutMs: REVIEW_REQUEST_TIMEOUT_MS,
        // The server is slow, not out of reach: as a lost connection it would
        // stop the whole queue, and the post does not need the review.
        timeoutCode: 'SERVER_ERROR',
        timeoutMessage: OUTBOX_COPIED_TEXTS.reviewTimedOut,
        ...run,
      });
      const parsed = ReviewAnswerSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AppError('SERVER_ERROR', MESSAGE_REVIEW_MALFORMED);
      }
      return reviewOf(parsed.data);
    },

    async publish(reportId) {
      await api.request(reportPublishPath(reportId), {
        method: HttpMethod.POST,
        timeoutMs: PUBLISH_REQUEST_TIMEOUT_MS,
        ...run,
      });
    },
  };
}
