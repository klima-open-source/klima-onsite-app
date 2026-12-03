import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { activationKeyDigitsOf } from '~/features/auth/activation-key';
import { normalizeCedula } from '~/features/auth/cedula';
import { isEasyPin } from '~/features/auth/pin';
import { CedulaEntryKind } from '../auth/auth-service';
import type { CedulaEntry } from '../auth/auth-service';
import { entryProblemOf, EntryFailure } from '../auth/entry-failure';
import { consentIsReady } from './consent';
import type { AccountConsent } from './consent';
import {
  EMPTY_ENTRY_FORM,
  EntryMode,
  entryProblems,
  entryStageOf,
  hasProblems,
  noticeOf,
  profileOf,
} from './entry-form';
import type {
  EntryForm,
  EntryNotice,
  EntryProblems,
  EntryProfile,
  EntryStage,
} from './entry-form';
import type { ReadLinkIdentity } from './link-identity';
import { ENTRY_FAILURE_TEXTS } from './texts';
import { digitsOf, MAX_PIN_DIGITS } from './pin-rules';

/** What entering needs from the rest of the app, so that it can be tried without a phone. */
export interface EntryDeps {
  readIdentity: ReadLinkIdentity;
  /** The Bogotá day, `YYYY-MM-DD`. */
  today(): string;
  consent: AccountConsent;
  enter(entry: CedulaEntry): Promise<void>;
  now(): number;
  onConnectivityRegained(onRegained: () => void): () => void;
}

export interface EntryController {
  stage: EntryStage;
  /** The name and the last four digits of the cédula of the attendance profile; never all of it. */
  profile: EntryProfile | null;
  /** The profile has no readable cédula: the person types hers. */
  cedulaEditable: boolean;
  /** The authorization must be accepted: always the first time, and on a login when the server says it changed. */
  consentNeeded: boolean;
  consent: AccountConsent;
  form: EntryForm;
  problems: EntryProblems;
  notice: EntryNotice | null;
  busy: boolean;
  setCedula(value: string): void;
  setKey(value: string): void;
  setPin(value: string): void;
  setPinRepeat(value: string): void;
  setConsent(accepted: boolean): void;
  submit(): Promise<void>;
  /** Reads the profile again: on return from attendance, on foreground and when the signal is back. */
  reload(): void;
}

const MAX_CEDULA_CHARS = 16;

/**
 * Entering with a cédula, from the attendance profile that was unlocked by its
 * face today to the session. The cédula is read inside `submit`, held in one
 * local value while it is sent, and dropped: state keeps its last four digits
 * (unless the profile has none readable, and the person types it). The PIN
 * and the key are cleared after every attempt. Nothing here is logged or
 * stored, and a lockout is never tried through: while the wait the server
 * named is running, pressing again only says so.
 */
export function useCedulaEntry(
  deps: EntryDeps,
  mode: EntryMode,
  onEntered: () => void,
): EntryController {
  const [profile, setProfile] = useState<EntryProfile | null | undefined>(
    undefined,
  );
  const [form, setForm] = useState<EntryForm>(EMPTY_ENTRY_FORM);
  const [problems, setProblems] = useState<EntryProblems>({});
  const [notice, setNotice] = useState<EntryNotice | null>(null);
  const [consentRequired, setConsentRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const lockedUntil = useRef(0);
  /** The server asks for an authorization this app does not hold: nothing more is sent until it is updated. */
  const needsUpdate = useRef(false);
  const sending = useRef(false);
  const mounted = useRef(true);
  const latest = useRef({ deps, profile, form, consentRequired, onEntered });
  latest.current = { deps, profile, form, consentRequired, onEntered };

  const reload = useCallback(() => {
    const { deps: current } = latest.current;
    current
      .readIdentity(current.today())
      .then(identity => {
        if (mounted.current) {
          setProfile(identity === null ? null : profileOf(identity));
        }
      })
      .catch(() => {
        if (mounted.current) setProfile(null);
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

  const consentNeeded = mode === EntryMode.FIRST_TIME || consentRequired;
  const cedulaEditable = profile != null && profile.cedulaLast4 === null;

  const edit = useCallback(
    (patch: Partial<EntryForm>, field: keyof EntryProblems) => {
      setForm(current => ({ ...current, ...patch }));
      setProblems(current => ({ ...current, [field]: undefined }));
      setNotice(null);
    },
    [],
  );

  const submit = useCallback(async () => {
    if (sending.current) return;
    const {
      deps: current,
      profile: shown,
      form: typed,
      consentRequired: needsConsent,
    } = latest.current;
    const mustAccept = mode === EntryMode.FIRST_TIME || needsConsent;
    // The gate is also here, not only in the view: nothing is sent on a text that is not finished.
    if (mustAccept && !consentIsReady(current.consent)) return;
    if (!shown) return;
    const editable = shown.cedulaLast4 === null;
    const found = entryProblems(mode, typed, {
      cedulaEditable: editable,
      consentNeeded: mustAccept,
    });
    setProblems(found);
    if (hasProblems(found)) return;
    if (needsUpdate.current) {
      setNotice({ failure: EntryFailure.UPDATE_REQUIRED, minutes: null });
      return;
    }
    const wait = lockedUntil.current - current.now();
    if (wait > 0) {
      setNotice({
        failure: EntryFailure.LOCKED,
        minutes: Math.max(1, Math.ceil(wait / 60_000)),
      });
      return;
    }
    sending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      // Read now, as the person entering: the profile may have changed since the screen drew.
      const identity = await current.readIdentity(current.today());
      if (
        identity === null ||
        !identity.markedToday ||
        identity.personaId !== shown.personaId
      ) {
        reload();
        return;
      }
      const cedula = normalizeCedula(editable ? typed.cedula : identity.cedula);
      if (cedula === null) return;
      // The PINs people reach for (and the ends of her own cédula) are refused before anything is asked of the server.
      if (mode === EntryMode.FIRST_TIME && isEasyPin(typed.pin, cedula)) {
        setProblems({ pin: ENTRY_FAILURE_TEXTS.weakPin });
        return;
      }
      const entry: CedulaEntry =
        mode === EntryMode.FIRST_TIME
          ? {
              kind: CedulaEntryKind.ACTIVATE,
              cedula,
              key: typed.key,
              pin: typed.pin,
              consentVersion: current.consent.version,
              claimantPersonaId: identity.personaId,
            }
          : {
              kind: CedulaEntryKind.LOGIN,
              cedula,
              pin: typed.pin,
              ...(needsConsent && typed.consent
                ? { consentVersion: current.consent.version }
                : {}),
              claimantPersonaId: identity.personaId,
            };
      try {
        await current.enter(entry);
      } catch (err) {
        let problem = entryProblemOf(err);
        if (problem.retryAfterSeconds !== null) {
          lockedUntil.current =
            current.now() + problem.retryAfterSeconds * 1_000;
        }
        if (problem.failure === EntryFailure.CONSENT_REQUIRED) {
          if (problem.requiredConsent === current.consent.version) {
            setConsentRequired(true);
          } else {
            // The text this app holds is not the one the server asks for: only an update can show it. No loop, no new try.
            problem = { ...problem, failure: EntryFailure.UPDATE_REQUIRED };
            needsUpdate.current = true;
          }
        }
        if (mounted.current) {
          // What was secret is not kept for another try: the person types it again.
          setForm(prev => ({ ...prev, pin: '', pinRepeat: '', key: '' }));
          setNotice(noticeOf(problem));
        }
        return;
      }
      if (mounted.current) {
        setForm(EMPTY_ENTRY_FORM);
        latest.current.onEntered();
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [mode, reload]);

  return {
    stage: entryStageOf({
      consentNeeded,
      consentReady: consentIsReady(deps.consent),
      profile,
    }),
    profile: profile ?? null,
    cedulaEditable,
    consentNeeded,
    consent: deps.consent,
    form,
    problems,
    notice,
    busy,
    setCedula: value =>
      edit({ cedula: digitsOf(value, MAX_CEDULA_CHARS) }, 'cedula'),
    setKey: value => edit({ key: activationKeyDigitsOf(value) }, 'key'),
    setPin: value => edit({ pin: digitsOf(value, MAX_PIN_DIGITS) }, 'pin'),
    setPinRepeat: value =>
      edit({ pinRepeat: digitsOf(value, MAX_PIN_DIGITS) }, 'pinRepeat'),
    setConsent: accepted => edit({ consent: accepted }, 'consent'),
    submit,
    reload,
  };
}
