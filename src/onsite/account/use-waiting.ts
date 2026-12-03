import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AppError, normalizeError } from '~/core/errors';
import { logger } from '~/core/logger';
import { AccountStatus } from '~/features/people/types';
import type { ClaimGateway } from './claim-gateway';

/** What the waiting screen says under its buttons after it asked or cancelled. */
export enum WaitingMessage {
  /** Asked, and the claim is still waiting. */
  NOT_YET = 'not_yet',
  OFFLINE = 'offline',
  ASK_FAILED = 'ask_failed',
  CANCEL_OFFLINE = 'cancel_offline',
  CANCEL_FAILED = 'cancel_failed',
}

export interface WaitingDeps {
  gateway: ClaimGateway;
  session: {
    noteAccount(account: AccountStatus | null): Promise<void>;
    /** Renews the session now: an approved account gets its role with it. */
    renewSession(): Promise<void>;
    signOut(): Promise<void>;
  };
  onConnectivityRegained(onRegained: () => void): () => void;
}

export interface WaitingController {
  message: WaitingMessage | null;
  asking: boolean;
  cancelling: boolean;
  leaving: boolean;
  /** The person's own question: says «todavía no» when the answer is no. */
  askAgain(): Promise<void>;
  cancelRequest(): Promise<void>;
  leave(): Promise<void>;
}

const LOG_SCOPE = 'account';

function isOffline(err: unknown): boolean {
  return (
    (err instanceof AppError ? err : normalizeError(err)).code === 'NETWORK'
  );
}

/**
 * Waiting for the approval. It asks `claim-status` — which does not spend the
 * refresh token — when the screen opens, when the app comes back to the front
 * and when the signal returns, silently; the person's own «Preguntar otra
 * vez» also says «todavía no». An approved answer renews the session once, for
 * the role; whatever the answer, the account state is written down, and the
 * shell moves the person by it. Nothing here waits on, or blocks, attendance.
 */
export function useWaiting(
  deps: WaitingDeps,
  /** Whether there is a claim worth asking about: only a pending or an approved account is. */
  asksByItself: boolean,
): WaitingController {
  const [message, setMessage] = useState<WaitingMessage | null>(null);
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const latest = useRef(deps);
  latest.current = deps;

  const ask = useCallback(async (manual: boolean) => {
    if (busy.current) return;
    busy.current = true;
    if (mounted.current) setAsking(true);
    const { gateway, session } = latest.current;
    let next: WaitingMessage | null = null;
    try {
      const account = await gateway.status();
      if (account === null) {
        next = manual ? WaitingMessage.ASK_FAILED : null;
      } else {
        await session.noteAccount(account);
        if (account === AccountStatus.PENDING && manual) {
          next = WaitingMessage.NOT_YET;
        }
        if (account === AccountStatus.ACTIVE) await session.renewSession();
      }
    } catch (err) {
      if (isOffline(err)) next = WaitingMessage.OFFLINE;
      else {
        logger.error(LOG_SCOPE, err);
        next = manual ? WaitingMessage.ASK_FAILED : null;
      }
    } finally {
      busy.current = false;
      if (mounted.current) {
        setAsking(false);
        setMessage(next);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!asksByItself) {
      return () => {
        mounted.current = false;
      };
    }
    ask(false).catch(err => logger.error(LOG_SCOPE, err));
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active')
        ask(false).catch(err => logger.error(LOG_SCOPE, err));
    });
    const unsubscribe = latest.current.onConnectivityRegained(() => {
      ask(false).catch(err => logger.error(LOG_SCOPE, err));
    });
    return () => {
      mounted.current = false;
      sub.remove();
      unsubscribe();
    };
  }, [ask, asksByItself]);

  const askAgain = useCallback(() => ask(true), [ask]);

  const cancelRequest = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setCancelling(true);
    const { gateway, session } = latest.current;
    let next: WaitingMessage | null = null;
    try {
      await gateway.cancel();
      await session.noteAccount(AccountStatus.UNCLAIMED);
    } catch (err) {
      if (isOffline(err)) next = WaitingMessage.CANCEL_OFFLINE;
      else {
        logger.error(LOG_SCOPE, err);
        next = WaitingMessage.CANCEL_FAILED;
      }
    } finally {
      busy.current = false;
      if (mounted.current) {
        setCancelling(false);
        setMessage(next);
      }
    }
  }, []);

  const leave = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLeaving(true);
    try {
      await latest.current.session.signOut();
    } catch (err) {
      logger.error(LOG_SCOPE, err);
    } finally {
      busy.current = false;
      if (mounted.current) setLeaving(false);
    }
  }, []);

  return {
    message,
    asking,
    cancelling,
    leaving,
    askAgain,
    cancelRequest,
    leave,
  };
}
