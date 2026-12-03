import { useCallback, useEffect, useRef, useState } from 'react';
import { logger } from '~/core/logger';
import { isConnected } from '../../platform/net-state';
import { entryProblemOf, EntryFailure } from '../auth/entry-failure';
import { bogotaDay } from '../version';
import type { DeleteRequestGateway } from './delete-request-gateway';
import type { DeleteRequestStore } from './delete-request-store';
import { DELETE_ACCOUNT_TEXTS } from './texts';

const HTTP_FORBIDDEN = 403;

export interface DeleteRequestController {
  /** The Bogotá day the request was sent; null while none was (or while the stored day is being read). */
  requestedOn: string | null;
  busy: boolean;
  /** What the last attempt said, in words; null before one. */
  message: string | null;
  request(): Promise<void>;
}

const NOT_BOUND_REASON = 'not_bound';

function failureLine(err: unknown, connected: boolean | null): string {
  const { failure } = entryProblemOf(err, connected);
  if (failure === EntryFailure.OFFLINE) return DELETE_ACCOUNT_TEXTS.offline;
  if (failure === EntryFailure.SERVER_DOWN)
    return DELETE_ACCOUNT_TEXTS.serverDown;
  if (failure === EntryFailure.UNREACHABLE)
    return DELETE_ACCOUNT_TEXTS.unreachable;
  const context = (
    err as {
      context?: { httpStatus?: number; payload?: { reason?: unknown } };
    }
  ).context;
  // The server's typed reason, exactly: any other 403 is not «not bound».
  if (
    context?.httpStatus === HTTP_FORBIDDEN &&
    context.payload?.reason === NOT_BOUND_REASON
  ) {
    return DELETE_ACCOUNT_TEXTS.notBound;
  }
  return DELETE_ACCOUNT_TEXTS.other;
}

/**
 * «Eliminar mi cuenta»: asks the office to erase the account and keeps only the day, by person. Asking is idempotent on
 * the server, so a second press (or a lost answer) is harmless. There is nothing to cancel from the phone.
 */
export function useDeleteRequest(input: {
  gateway: DeleteRequestGateway;
  store: DeleteRequestStore;
  /** The person's key (`ownerKeyOf`); null when the account holds nobody (nothing can be asked). */
  ownerKey: string | null;
  /** The phone's own word on its network when the call failed; the platform's unless a test gives another. */
  connectivity?: () => Promise<boolean | null>;
}): DeleteRequestController {
  const { gateway, store, ownerKey } = input;
  const [requestedOn, setRequestedOn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sending = useRef(false);
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    let cancelled = false;
    setRequestedOn(null);
    if (ownerKey === null) return undefined;
    store
      .read(ownerKey)
      .then(day => {
        if (!cancelled) setRequestedOn(day);
      })
      .catch(err => logger.error('delete-request', err));
    return () => {
      cancelled = true;
    };
  }, [store, ownerKey]);

  const request = useCallback(async () => {
    if (sending.current || ownerKey === null) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const requestedAt = await gateway.request();
      // The day the office has it (the first one, when asked again), in Bogotá.
      const day = bogotaDay(new Date(requestedAt));
      await store
        .write(ownerKey, day)
        .catch(err => logger.error('delete-request', err));
      setRequestedOn(day);
    } catch (err) {
      const connected = await (
        latest.current.connectivity ?? isConnected
      )().catch(() => null);
      setMessage(failureLine(err, connected));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }, [gateway, store, ownerKey]);

  return { requestedOn, busy, message, request };
}
