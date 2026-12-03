/**
 * Changing the PIN on the wire (`POST /api/auth/native/pin`, as the signed-in
 * person), and the only file that knows its shape. Neither PIN is logged or
 * kept: the api scrubs the request from every error it throws.
 */
import { SUBMIT_REQUEST_TIMEOUT_MS } from '~/features/reports/outbox-timeouts';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';

const PIN_PATH = '/api/auth/native/pin';

export interface PinGateway {
  /** Throws an `AppError`: read it with `entryProblemOf` (a wrong current PIN is «credentials»). */
  change(currentPin: string, newPin: string): Promise<void>;
}

export function createPinGateway(api: OnsiteApi): PinGateway {
  return {
    async change(currentPin, newPin) {
      await api.request<unknown>(PIN_PATH, {
        method: HttpMethod.POST,
        body: { currentPin, newPin },
        timeoutMs: SUBMIT_REQUEST_TIMEOUT_MS,
      });
    },
  };
}
