import { normalizeActivationKey } from '~/features/auth/activation-key';
import { normalizeCedula } from '~/features/auth/cedula';
import type { AccountEndReason } from '~/features/people/types';
import { isPinFormat } from '~/features/auth/pin';
import { EntryFailure, minutesOf } from '../auth/entry-failure';
import type { EntryProblem } from '../auth/entry-failure';
import type { LinkIdentity } from './link-identity';
import { ENTRY_FAILURE_TEXTS, ENTRY_PROBLEM_TEXTS, ENTRY_TEXTS } from './texts';

/** Which of the two entry screens a form belongs to. */
export enum EntryMode {
  /** «Entrar a reportar»: the cédula and the PIN. */
  LOGIN = 'login',
  /** «Primera vez»: the cédula, the temporary key, a PIN chosen now and the authorization. */
  FIRST_TIME = 'first_time',
}

/** What the screen needs of the attendance profile: never the cédula itself, only its last digits. */
export interface EntryProfile {
  personaId: number;
  name: string;
  /** Null when the profile's cédula is not one `normalizeCedula` accepts: then the person types hers. */
  cedulaLast4: string | null;
  markedToday: boolean;
}

export function profileOf(identity: LinkIdentity): EntryProfile {
  const digits = normalizeCedula(identity.cedula);
  return {
    personaId: identity.personaId,
    name: identity.name,
    cedulaLast4: digits === null ? null : digits.slice(-4),
    markedToday: identity.markedToday,
  };
}

/** What is typed. `cedula` only matters when the profile has none readable. */
export interface EntryForm {
  cedula: string;
  key: string;
  pin: string;
  pinRepeat: string;
  consent: boolean;
}

export const EMPTY_ENTRY_FORM: EntryForm = {
  cedula: '',
  key: '',
  pin: '',
  pinRepeat: '',
  consent: false,
};

export interface EntryProblems {
  cedula?: string;
  key?: string;
  pin?: string;
  pinRepeat?: string;
  consent?: string;
}

export function hasProblems(problems: EntryProblems): boolean {
  return Object.values(problems).some(text => text !== undefined);
}

/** Each field's problem, before anything is asked of the server. The key and the PIN are never judged beyond their shape. */
export function entryProblems(
  mode: EntryMode,
  form: EntryForm,
  options: { cedulaEditable: boolean; consentNeeded: boolean },
): EntryProblems {
  const problems: EntryProblems = {};
  if (options.cedulaEditable) {
    if (form.cedula.trim() === '') problems.cedula = ENTRY_PROBLEM_TEXTS.cedula;
    else if (normalizeCedula(form.cedula) === null) {
      problems.cedula = ENTRY_PROBLEM_TEXTS.cedulaInvalid;
    }
  }
  if (mode === EntryMode.FIRST_TIME && form.key.trim() === '') {
    problems.key = ENTRY_PROBLEM_TEXTS.key;
  } else if (
    mode === EntryMode.FIRST_TIME &&
    normalizeActivationKey(form.key) === null
  ) {
    problems.key = ENTRY_PROBLEM_TEXTS.keyShape;
  }
  if (form.pin === '') problems.pin = ENTRY_PROBLEM_TEXTS.pin;
  else if (mode === EntryMode.FIRST_TIME && !isPinFormat(form.pin)) {
    problems.pin = ENTRY_PROBLEM_TEXTS.pinFormat;
  }
  if (mode === EntryMode.FIRST_TIME && form.pin !== form.pinRepeat) {
    problems.pinRepeat = ENTRY_PROBLEM_TEXTS.pinMatch;
  }
  if (options.consentNeeded && !form.consent) {
    problems.consent = ENTRY_PROBLEM_TEXTS.consent;
  }
  return problems;
}

/** What the entry screens show first, before (or instead of) the form. */
export enum EntryStage {
  READING = 'reading',
  NO_PROFILE = 'no_profile',
  NEEDS_MARK = 'needs_mark',
  /** The authorization has something legal has not finished, and one is needed: nothing to accept yet. */
  UNAVAILABLE = 'unavailable',
  FORM = 'form',
}

export function entryStageOf(state: {
  consentNeeded: boolean;
  consentReady: boolean;
  /** Undefined while the profile is being read; null when there is none. */
  profile: EntryProfile | null | undefined;
}): EntryStage {
  const { profile } = state;
  if (profile === undefined) return EntryStage.READING;
  if (profile === null) return EntryStage.NO_PROFILE;
  if (!profile.markedToday) return EntryStage.NEEDS_MARK;
  if (state.consentNeeded && !state.consentReady) return EntryStage.UNAVAILABLE;
  return EntryStage.FORM;
}

/** A failed attempt, as the screen says it. */
export interface EntryNotice {
  failure: EntryFailure;
  /** Only for LOCKED. */
  minutes: number | null;
}

export function noticeOf(problem: EntryProblem): EntryNotice {
  return {
    failure: problem.failure,
    minutes:
      problem.retryAfterSeconds === null
        ? null
        : minutesOf(problem.retryAfterSeconds),
  };
}

/** The sentence for a notice; the locked one has its hint after it (`lockedHint`). */
export function noticeLine(mode: EntryMode, notice: EntryNotice): string {
  switch (notice.failure) {
    case EntryFailure.CREDENTIALS:
      return mode === EntryMode.FIRST_TIME
        ? ENTRY_FAILURE_TEXTS.credentialsFirst
        : ENTRY_FAILURE_TEXTS.credentials;
    case EntryFailure.LOCKED:
      return ENTRY_FAILURE_TEXTS.locked(notice.minutes ?? 1);
    case EntryFailure.RESET_REQUIRED:
      return ENTRY_FAILURE_TEXTS.resetRequired;
    case EntryFailure.DEVICE_BUSY:
      return ENTRY_FAILURE_TEXTS.deviceBusy(notice.minutes ?? 1);
    case EntryFailure.DEVICE_UNAVAILABLE:
      return ENTRY_FAILURE_TEXTS.deviceUnavailable;
    case EntryFailure.SERVER_DOWN:
      return ENTRY_FAILURE_TEXTS.serverDown;
    case EntryFailure.UNREACHABLE:
      return ENTRY_FAILURE_TEXTS.unreachable;
    case EntryFailure.UPDATE_REQUIRED:
      return ENTRY_FAILURE_TEXTS.updateRequired;
    case EntryFailure.UNAVAILABLE:
      return ENTRY_FAILURE_TEXTS.unavailable;
    case EntryFailure.OFFLINE:
      return ENTRY_FAILURE_TEXTS.offline;
    case EntryFailure.WEAK_PIN:
      return ENTRY_FAILURE_TEXTS.weakPin;
    case EntryFailure.CONSENT_REQUIRED:
      return ENTRY_FAILURE_TEXTS.consentRequired;
    case EntryFailure.OTHER:
      return ENTRY_FAILURE_TEXTS.other;
  }
}

/** What the screen says above the form when this phone's account ended: the reason the server gave, or the honest «no sabemos cuál». */
export function endedLine(reason: AccountEndReason | null): string {
  return reason === null
    ? ENTRY_TEXTS.ended.unknown
    : ENTRY_TEXTS.ended[reason];
}
