import { useCallback, useRef, useState } from 'react';
import { isConnected } from '../../platform/net-state';
import { entryProblemOf, EntryFailure } from '../auth/entry-failure';
import {
  ENTRY_FAILURE_TEXTS,
  ENTRY_PROBLEM_TEXTS,
  CHANGE_PIN_TEXTS,
} from './texts';
import { isEasyPin, isPinFormat } from '~/features/auth/pin';
import { digitsOf, MAX_PIN_DIGITS } from './pin-rules';
import type { PinGateway } from './pin-gateway';

export interface ChangePinForm {
  current: string;
  next: string;
  repeat: string;
}

const EMPTY: ChangePinForm = { current: '', next: '', repeat: '' };

export interface ChangePinController {
  form: ChangePinForm;
  problems: Partial<Record<keyof ChangePinForm, string>>;
  /** What the last attempt said; null before one. */
  message: string | null;
  done: boolean;
  busy: boolean;
  set(field: keyof ChangePinForm, value: string): void;
  submit(): Promise<void>;
}

function failureOf(err: unknown, connected: boolean | null) {
  return entryProblemOf(err, connected);
}

function failureLine(problem: ReturnType<typeof entryProblemOf>): string {
  const { failure, retryAfterSeconds } = problem;
  switch (failure) {
    case EntryFailure.CREDENTIALS:
      return CHANGE_PIN_TEXTS.wrongCurrent;
    case EntryFailure.LOCKED:
      return ENTRY_FAILURE_TEXTS.locked(
        Math.max(1, Math.ceil((retryAfterSeconds ?? 60) / 60)),
      );
    case EntryFailure.WEAK_PIN:
      return ENTRY_FAILURE_TEXTS.weakPin;
    case EntryFailure.OFFLINE:
      return CHANGE_PIN_TEXTS.offline;
    case EntryFailure.RESET_REQUIRED:
      return CHANGE_PIN_TEXTS.resetRequired;
    case EntryFailure.SERVER_DOWN:
      return CHANGE_PIN_TEXTS.serverDown;
    case EntryFailure.UNREACHABLE:
      return CHANGE_PIN_TEXTS.unreachable;
    case EntryFailure.DEVICE_BUSY:
    case EntryFailure.DEVICE_UNAVAILABLE:
    case EntryFailure.UPDATE_REQUIRED:
    case EntryFailure.UNAVAILABLE:
      return CHANGE_PIN_TEXTS.unavailable;
    case EntryFailure.CONSENT_REQUIRED:
    case EntryFailure.OTHER:
      return CHANGE_PIN_TEXTS.other;
  }
}

/** «Cambiar mi PIN»: the one now and the new one twice. Nothing is logged, kept or left in the fields after an attempt. */
export function useChangePin(
  gateway: PinGateway,
  /** The phone's own word on its network when the call failed; the platform's unless a test gives another. */
  connectivity: () => Promise<boolean | null> = isConnected,
): ChangePinController {
  const [form, setForm] = useState<ChangePinForm>(EMPTY);
  const [problems, setProblems] = useState<ChangePinController['problems']>({});
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const latest = useRef(form);
  latest.current = form;

  const set = useCallback((field: keyof ChangePinForm, value: string) => {
    setForm(current => ({
      ...current,
      [field]: digitsOf(value, MAX_PIN_DIGITS),
    }));
    setProblems(current => ({ ...current, [field]: undefined }));
    setMessage(null);
    setDone(false);
  }, []);

  const submit = useCallback(async () => {
    if (sending.current) return;
    const typed = latest.current;
    const found: ChangePinController['problems'] = {};
    if (typed.current === '') found.current = ENTRY_PROBLEM_TEXTS.pin;
    if (!isPinFormat(typed.next)) found.next = ENTRY_PROBLEM_TEXTS.pinFormat;
    // Only the PINs everyone reaches for: «Cambiar mi PIN» does not know her cédula here, and the server does not check its ends either (the first time does).
    else if (isEasyPin(typed.next)) found.next = ENTRY_FAILURE_TEXTS.weakPin;
    else if (typed.next !== typed.repeat)
      found.repeat = ENTRY_PROBLEM_TEXTS.pinMatch;
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await gateway.change(typed.current, typed.next);
      setForm(EMPTY);
      setDone(true);
    } catch (err) {
      const connected = await connectivity().catch(() => null);
      const problem = failureOf(err, connected);
      // Emptied only when what she typed was refused (a wrong PIN now, a new one too easy to guess); a failure that is
      // not about it — no signal, a service that does not answer, a wait — keeps it. Memory only.
      if (problem.failure === EntryFailure.CREDENTIALS) setForm(EMPTY);
      else if (problem.failure === EntryFailure.WEAK_PIN) {
        setForm(current => ({ ...current, next: '', repeat: '' }));
      }
      setMessage(failureLine(problem));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }, [gateway, connectivity]);

  return { form, problems, message, done, busy, set, submit };
}
