import { useEffect, useRef, useState } from 'react';
import { logger } from '~/core/logger';

/**
 * Sign-out is bounded by the session service (~16 s); this is the screen's own
 * net, so a service that never answers can never leave the button spinning.
 */
export const SIGN_OUT_SCREEN_DEADLINE_MS = 20_000;

/** Sign-out with progress: it can take ~16 s, and the screen is never left stuck whatever happens. */
export function useSignOut(
  signOut: () => Promise<void>,
  /** The net for the whole of `signOut` (longer when it first finishes something). */
  deadlineMs: number = SIGN_OUT_SCREEN_DEADLINE_MS,
): {
  signingOut: boolean;
  run: () => Promise<void>;
} {
  const [signingOut, setSigningOut] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setSigningOut(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        signOut(),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, deadlineMs);
        }),
      ]);
    } catch (err) {
      logger.error('sign-out', err);
    } finally {
      clearTimeout(timer);
      running.current = false;
      if (mounted.current) setSigningOut(false);
    }
  };
  return { signingOut, run };
}
