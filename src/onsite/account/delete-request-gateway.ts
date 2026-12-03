/**
 * «Eliminar mi cuenta» on the wire (`POST /api/auth/native/delete-request`, as the signed-in person, no body), and the
 * only file that knows its shape. The server answers 200 `{ requestedAt }` and is idempotent: asking twice answers the
 * first date. A 403 with a typed reason says the account is not bound to a person.
 */
import { z } from 'zod';
import { AppError } from '~/core/errors';
import { SUBMIT_REQUEST_TIMEOUT_MS } from '~/features/reports/outbox-timeouts';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';

const DELETE_REQUEST_PATH = '/api/auth/native/delete-request';
const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';

const AnswerSchema = z.object({
  requestedAt: z.string().datetime({ offset: true }),
});

export interface DeleteRequestGateway {
  /** The instant the office received the request (the first one, when asked again). Throws an `AppError`. */
  request(): Promise<string>;
}

export function createDeleteRequestGateway(
  api: OnsiteApi,
): DeleteRequestGateway {
  return {
    async request() {
      const raw = await api.request<unknown>(DELETE_REQUEST_PATH, {
        method: HttpMethod.POST,
        timeoutMs: SUBMIT_REQUEST_TIMEOUT_MS,
      });
      const answer = AnswerSchema.safeParse(raw);
      if (!answer.success)
        throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
      return answer.data.requestedAt;
    },
  };
}
