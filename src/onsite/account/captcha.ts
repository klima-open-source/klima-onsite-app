import { createContext, useContext } from 'react';

/**
 * Where a CAPTCHA will plug in. The server may ask for the answer to a security
 * check when it creates the phone's own account (`/device`); this app has no
 * such screen yet, so by default there is nobody to ask and the call goes
 * without one. The day there is one, a provider above the app answers here and
 * nothing else changes.
 */
export interface CaptchaTokenProvider {
  /** The answer to a check the person solved, or undefined when there is none. */
  token(): Promise<string | undefined>;
}

const CaptchaContext = createContext<CaptchaTokenProvider | null>(null);

export const CaptchaProvider = CaptchaContext.Provider;

export function useCaptchaProvider(): CaptchaTokenProvider | null {
  return useContext(CaptchaContext);
}
