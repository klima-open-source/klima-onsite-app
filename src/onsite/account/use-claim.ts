import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AccountStatus } from '~/features/people/types';
import type { ClaimableRole } from '~/features/people/types';
import { DeviceFailure, deviceProblemOf } from '../auth/device-failure';
import type { CaptchaTokenProvider } from './captcha';
import {
  claimProblems,
  claimRequestOf,
  ClaimStage,
  claimStageOf,
  deviceFailureLine,
  EMPTY_CLAIM_FORM,
  hasProblems,
  profileOf,
  refusalLine,
} from './claim-form';
import type { ClaimForm, ClaimProblems, ClaimProfile } from './claim-form';
import { ClaimRefusal } from './claim-gateway';
import type { ClaimGateway } from './claim-gateway';
import { consentIsReady } from './consent';
import type { ClaimConsent } from './consent';
import { claimsCanBeMade } from './claim-availability';
import type { ClaimAvailabilityReader } from './claim-availability';
import type { DeviceBackoff } from './device-backoff';
import type { ReadLinkIdentity } from './link-identity';
import { CLAIM_REFUSAL_TEXTS } from './texts';

/** What the claim needs from the rest of the app, so that it can be tried without a phone. */
export interface ClaimDeps {
  readIdentity: ReadLinkIdentity;
  /** The Bogotá day, `YYYY-MM-DD`. */
  today(): string;
  consent: ClaimConsent;
  gateway: ClaimGateway;
  session: {
    /** The phone already has its own account: asking for it again is not needed. */
    hasDeviceSession: boolean;
    activateDevice(captchaToken?: string): Promise<void>;
    noteAccount(account: AccountStatus | null): Promise<void>;
    /** The attendance profile this phone's account is bound to; null when it is bound to none. */
    claimantPersonaId: number | null;
    noteClaimant(personaId: number | null): Promise<void>;
  };
  captcha: CaptchaTokenProvider | null;
  backoff: DeviceBackoff;
  /** Asked before the phone's own account is created: nothing is created for claims that cannot be made. */
  availability: ClaimAvailabilityReader;
  isConnected(): Promise<boolean | null>;
  onConnectivityRegained(onRegained: () => void): () => void;
}

export interface ClaimController {
  stage: ClaimStage;
  /** Only while it is the person's own: the name and the last digits of her cédula, never all of it. */
  profile: ClaimProfile | null;
  consent: ClaimConsent;
  form: ClaimForm;
  problems: ClaimProblems;
  /** What the last send said, in the screen's words; null when nothing is pending to say. */
  notice: string | null;
  busy: boolean;
  setCompany(value: string): void;
  setRole(role: ClaimableRole): void;
  setCode(value: string): void;
  setConsent(accepted: boolean): void;
  submit(): Promise<void>;
  /** Reads the profile and the signal again: on return from attendance, on foreground and when the signal is back. */
  reload(): void;
}

/**
 * The claim, from the profile on the phone to «Esperando aprobación». The
 * cédula is read only inside `submit`, held in one local value while it is
 * sent, and dropped: state keeps its last four digits. The phone's own account
 * is asked for here and only here, when the person presses ENVIAR — never
 * before, never twice, and after a refusal never by itself.
 */
export function useClaim(deps: ClaimDeps, onSent: () => void): ClaimController {
  const [profile, setProfile] = useState<ClaimProfile | null | undefined>(
    undefined,
  );
  const [online, setOnline] = useState<boolean | null>(null);
  /** What the server says of claims; undefined while unknown (or when it could not be asked: the server then decides). */
  const [canBeMade, setCanBeMade] = useState<boolean | undefined>(undefined);
  const [form, setForm] = useState<ClaimForm>(EMPTY_CLAIM_FORM);
  const [problems, setProblems] = useState<ClaimProblems>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(true);
  // The latest of everything, without being a reason to read again.
  const latest = useRef({ deps, profile, form, onSent });
  latest.current = { deps, profile, form, onSent };

  const reload = useCallback(() => {
    const { deps: current } = latest.current;
    Promise.all([
      current.readIdentity(current.today()),
      current.isConnected(),
      // Only for a phone that has no account yet: with one, the claim is the only thing left to ask.
      current.session.hasDeviceSession
        ? Promise.resolve(undefined)
        : current.availability
            .read()
            .then(claimsCanBeMade)
            .catch(() => undefined),
    ])
      .then(([identity, connected, available]) => {
        if (!mounted.current) return;
        setProfile(identity === null ? null : profileOf(identity));
        setOnline(connected);
        setCanBeMade(available);
      })
      .catch(() => {
        if (!mounted.current) return;
        setProfile(null);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    reload();
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') reload();
    });
    const unsubscribe = latest.current.deps.onConnectivityRegained(reload);
    return () => {
      mounted.current = false;
      sub.remove();
      unsubscribe();
    };
  }, [reload]);

  const edit = useCallback(
    (patch: Partial<ClaimForm>, field: keyof ClaimProblems) => {
      setForm(current => ({ ...current, ...patch }));
      setProblems(current => ({ ...current, [field]: undefined }));
      setNotice(null);
    },
    [],
  );

  const submit = useCallback(async () => {
    if (sending.current) return;
    const { deps: current, profile: shown, form: typed } = latest.current;
    // The gate is also here, not only in the view: nothing is sent on a text that is not finished.
    if (!consentIsReady(current.consent)) return;
    const found = claimProblems(typed);
    setProblems(found);
    if (hasProblems(found) || !shown) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    const previousClaimant = current.session.claimantPersonaId;
    try {
      if (!current.session.hasDeviceSession) {
        try {
          if (!claimsCanBeMade(await current.availability.read())) {
            setCanBeMade(false);
            setNotice(deviceFailureLine(DeviceFailure.CLOSED));
            return;
          }
        } catch (err) {
          // No signal for this one step is said so; any other failure leaves the decision to the server.
          if (deviceProblemOf(err).failure === DeviceFailure.OFFLINE) {
            setNotice(CLAIM_REFUSAL_TEXTS.needsSignal);
            return;
          }
        }
        const wait = await current.backoff.remainingSeconds();
        if (wait > 0) {
          setNotice(deviceFailureLine(DeviceFailure.RATE_LIMITED));
          return;
        }
        try {
          await current.session.activateDevice(await current.captcha?.token());
        } catch (err) {
          const problem = deviceProblemOf(err);
          if (problem.failure === DeviceFailure.CLOSED) setCanBeMade(false);
          if (problem.retryAfterSeconds !== null) {
            await current.backoff.hold(problem.retryAfterSeconds);
          }
          setNotice(deviceFailureLine(problem.failure));
          return;
        }
      }
      // Read now, as the person sending: the profile may have changed since the screen drew.
      const identity = await current.readIdentity(current.today());
      const request =
        identity !== null &&
        identity.markedToday &&
        identity.personaId === shown.personaId
          ? claimRequestOf(identity, typed, current.consent.version)
          : null;
      if (request === null) {
        reload();
        return;
      }
      // The account is this profile's from the moment its claim leaves: if the answer is lost, a second try
      // finds the same profile asking (and a different one does not).
      await current.session.noteClaimant(shown.personaId);
      const answer = await current.gateway.submit(request);
      if (answer.received) {
        await current.session.noteAccount(AccountStatus.PENDING);
        if (mounted.current) latest.current.onSent();
        return;
      }
      if (answer.refusal === ClaimRefusal.ALREADY_PENDING) {
        // «Ya tienes una solicitud» is «received» only for the profile that sent it.
        if (previousClaimant === shown.personaId) {
          await current.session.noteAccount(AccountStatus.PENDING);
          if (mounted.current) latest.current.onSent();
          return;
        }
        await current.session.noteClaimant(previousClaimant);
        setNotice(CLAIM_REFUSAL_TEXTS.pendingOfAnother);
        return;
      }
      // A refusal that settles it leaves the account as it was; no signal or a failure may have been received.
      if (
        answer.refusal !== ClaimRefusal.OFFLINE &&
        answer.refusal !== ClaimRefusal.OTHER
      ) {
        await current.session.noteClaimant(previousClaimant);
      }
      if (answer.refusal === ClaimRefusal.CONSENT_OUTDATED) {
        setForm(prev => ({ ...prev, consent: false }));
      }
      setNotice(refusalLine(answer.refusal));
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [reload]);

  return {
    stage: claimStageOf({
      consentReady: consentIsReady(deps.consent),
      profile,
      online,
      claimsCanBeMade: canBeMade,
    }),
    profile: profile ?? null,
    consent: deps.consent,
    form,
    problems,
    notice,
    busy,
    setCompany: value => edit({ company: value }, 'company'),
    setRole: role => edit({ role }, 'role'),
    setCode: value => edit({ code: value }, 'code'),
    setConsent: accepted => edit({ consent: accepted }, 'consent'),
    submit,
    reload,
  };
}
