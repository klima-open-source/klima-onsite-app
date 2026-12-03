/**
 * How «Foto del día» reaches Klima from the phone, and the only file that knows the shape of its answers: read as
 * `unknown`, narrowed here, mapped to the app's own types. Two doors:
 *
 * - `createFrameGateway`: the call that sends one frame, for the outbox's run (`runner.ts`). It rides that run's
 *   signal and its person (`sentAs`): the client reads the token's own `sub` before each send, so a frame never
 *   goes out under someone else's session (a phone is shared). The photo goes as a file on disk, read by React
 *   Native's networking at send time. A file the phone cannot read is «retry later» (`UNKNOWN`), never a refusal.
 * - `createPhotoDayApi`: what the screens ask: the points of today, creating a point, the reference photo.
 *
 * No position travels: the only fields are the ones named in `PhotoFrameField` and `PhotoPointField`.
 */
import { z } from 'zod';
import { AppError, normalizeError } from '~/core/errors';
import {
  PhotoFrameField,
  PhotoPointField,
  PhotosEndpoint,
  photoPointFramesPath,
  photoPointReferencePath,
} from '~/features/fotograma/rules';
import type { TodayPhotoPoints } from '~/features/fotograma/types';
import { uploadTimeoutMs } from '~/features/reports/outbox-timeouts';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';
import type { NativeFile } from '../outbox/sqlite-store';
import type { QueuedFrame } from './frames-queue';

const SMALL_REQUEST_TIMEOUT_MS = 15_000;
const MESSAGE_FILE_UNREADABLE =
  'El teléfono no pudo leer la foto. Se intenta de nuevo.';
const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';
const MESSAGE_REFERENCE_UNREADABLE = 'No se pudo leer la foto de referencia.';

/** The photo's file as the sender hands it. */
export type FrameFile = Pick<NativeFile, 'uri' | 'mime' | 'size'>;

export interface FrameGateway {
  uploadFrame(frame: QueuedFrame, file: FrameFile): Promise<void>;
}

/** What the server answers to «today»: shared with the copy kept on the phone. */
export const TodaySchema = z.object({
  today: z.string(),
  projectId: z.string().nullable(),
  points: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      hint: z.string().nullable(),
      covered: z.boolean(),
    }),
  ),
});

export function createFrameGateway(deps: {
  api: OnsiteApi;
  sizeOfUri: (uri: string) => Promise<number | null>;
  signal: AbortSignal;
  sentAs: string;
}): FrameGateway {
  const { api } = deps;
  const run = { signal: deps.signal, sentAs: deps.sentAs };

  async function isWhole(file: FrameFile): Promise<boolean> {
    try {
      return (await deps.sizeOfUri(file.uri)) === file.size;
    } catch {
      return false;
    }
  }

  return {
    async uploadFrame(frame, file) {
      // Checked here: a file that vanished would otherwise go as an empty part and be refused for good.
      if (!(await isWhole(file))) {
        throw new AppError('UNKNOWN', MESSAGE_FILE_UNREADABLE);
      }
      const form = new FormData();
      form.append(PhotoFrameField.ID, frame.id);
      form.append(PhotoFrameField.FRAMING, frame.framing);
      form.append(PhotoFrameField.CAPTURED_AT, frame.capturedAt);
      // What time the phone thinks it is as it sends: the server corrects a capture time written by a wrong clock.
      form.append(PhotoFrameField.CLIENT_NOW, new Date().toISOString());
      form.append(PhotoFrameField.FILE, {
        uri: file.uri,
        type: file.mime,
        name: `${frame.id}.jpg`,
      });
      try {
        await api.request(photoPointFramesPath(frame.pointId), {
          method: HttpMethod.POST,
          body: form,
          timeoutMs: uploadTimeoutMs(file.size),
          ...run,
        });
      } catch (err) {
        const error = normalizeError(err);
        // A refusal of a file the phone could not read is about the phone, not the photo.
        if (error.code === 'BAD_REQUEST' && !(await isWhole(file))) {
          throw new AppError('UNKNOWN', MESSAGE_FILE_UNREADABLE);
        }
        throw error;
      }
    },
  };
}

/** What a screen sends to create a point. */
export interface NewPointRequest {
  id: string;
  projectId: string;
  name: string;
  hint: string;
  photo: FrameFile;
}

export interface PhotoDayApi {
  /** What the person is asked today. Rejects without signal. */
  fetchToday(userId: string): Promise<TodayPhotoPoints>;
  /** Creates the point with its reference photo. Rejects without signal. */
  createPoint(userId: string, point: NewPointRequest): Promise<void>;
  /** The reference photo of a point as a `data:` address, for the ghost over the camera. */
  fetchReference(userId: string, pointId: string): Promise<string>;
}

/** A blob as a `data:` address: the camera's ghost needs no file and no header. */
function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new AppError('UNKNOWN', MESSAGE_REFERENCE_UNREADABLE));
    reader.onloadend = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new AppError('UNKNOWN', MESSAGE_REFERENCE_UNREADABLE));
    reader.readAsDataURL(blob);
  });
}

export function createPhotoDayApi(api: OnsiteApi): PhotoDayApi {
  return {
    async fetchToday(userId) {
      const raw = await api.request<unknown>(PhotosEndpoint.TODAY, {
        timeoutMs: SMALL_REQUEST_TIMEOUT_MS,
        sentAs: userId,
      });
      const parsed = TodaySchema.safeParse(raw);
      if (!parsed.success) throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
      return parsed.data;
    },

    async createPoint(userId, point) {
      const form = new FormData();
      form.append(PhotoPointField.ID, point.id);
      form.append(PhotoPointField.PROJECT_ID, point.projectId);
      form.append(PhotoPointField.NAME, point.name);
      form.append(PhotoPointField.HINT, point.hint);
      form.append(PhotoPointField.FILE, {
        uri: point.photo.uri,
        type: point.photo.mime,
        name: `${point.id}.jpg`,
      });
      await api.request(PhotosEndpoint.POINTS, {
        method: HttpMethod.POST,
        body: form,
        timeoutMs: uploadTimeoutMs(point.photo.size),
        sentAs: userId,
      });
    },

    async fetchReference(userId, pointId) {
      const blob = await api.request<Blob>(photoPointReferencePath(pointId), {
        timeoutMs: SMALL_REQUEST_TIMEOUT_MS,
        sentAs: userId,
      });
      return blobToDataUri(blob);
    },
  };
}
