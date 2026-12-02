import { normalizeCedula } from '~/features/auth/cedula';
import { ClaimableRole } from '~/features/people/types';
import { DeviceFailure } from '../auth/device-failure';
import { ClaimRefusal } from './claim-gateway';
import type { ClaimRequest } from './claim-gateway';
import type { LinkIdentity } from './link-identity';
import {
  CLAIM_PROBLEM_TEXTS,
  CLAIM_REFUSAL_TEXTS,
  CLAIM_ROLE_TEXTS,
  DEVICE_FAILURE_TEXTS,
} from './texts';

/** The company's length the database accepts (`claim_account`: 1 to 80). */
export const MAX_COMPANY_LENGTH = 80;

/** The three roles a claim may ask for, in the order the screen offers them. */
export const CLAIM_ROLES: ReadonlyArray<{
  role: ClaimableRole;
  label: string;
  description: string;
}> = [
  ClaimableRole.RESIDENT,
  ClaimableRole.STOREKEEPER,
  ClaimableRole.SAFETY_OFFICER,
].map(role => ({ role, ...CLAIM_ROLE_TEXTS[role] }));

/** What the screen needs of the attendance profile: never the cédula itself, only its last digits. */
export interface ClaimProfile {
  personaId: number;
  name: string;
  /** Null when the profile's cédula is not one `normalizeCedula` accepts (a passport, say). */
  cedulaLast4: string | null;
  markedToday: boolean;
}

export function profileOf(identity: LinkIdentity): ClaimProfile {
  const digits = normalizeCedula(identity.cedula);
  return {
    personaId: identity.personaId,
    name: identity.name,
    cedulaLast4: digits === null ? null : digits.slice(-4),
    markedToday: identity.markedToday,
  };
}

export interface ClaimForm {
  company: string;
  role: ClaimableRole | null;
  code: string;
  consent: boolean;
}

export const EMPTY_CLAIM_FORM: ClaimForm = {
  company: '',
  role: null,
  code: '',
  consent: false,
};

export interface ClaimProblems {
  company?: string;
  role?: string;
  code?: string;
  consent?: string;
}

/** Each field's problem; empty when the form can be sent. */
export function claimProblems(form: ClaimForm): ClaimProblems {
  const problems: ClaimProblems = {};
  const company = form.company.trim();
  if (company === '') problems.company = CLAIM_PROBLEM_TEXTS.company;
  else if (company.length > MAX_COMPANY_LENGTH) {
    problems.company = CLAIM_PROBLEM_TEXTS.companyLong;
  }
  if (form.role === null) problems.role = CLAIM_PROBLEM_TEXTS.role;
  if (form.code.replace(/[\s-]/g, '') === '') {
    problems.code = CLAIM_PROBLEM_TEXTS.code;
  }
  if (!form.consent) problems.consent = CLAIM_PROBLEM_TEXTS.consent;
  return problems;
}

export function hasProblems(problems: ClaimProblems): boolean {
  return Object.values(problems).some(text => text !== undefined);
}

/**
 * The claim, from the identity read at the moment of sending: the cédula as
 * digits (the same function the server hashes with), the profile's name and
 * what was typed. Null when it cannot be sent: no valid cédula, or a form with problems.
 */
export function claimRequestOf(
  identity: LinkIdentity,
  form: ClaimForm,
  consentVersion: string,
): ClaimRequest | null {
  const cedula = normalizeCedula(identity.cedula);
  if (
    cedula === null ||
    form.role === null ||
    hasProblems(claimProblems(form))
  ) {
    return null;
  }
  return {
    cedula,
    name: identity.name,
    company: form.company.trim(),
    role: form.role,
    code: form.code,
    consentVersion,
  };
}

/** What the claim screen shows first, before (or instead of) the form. */
export enum ClaimStage {
  READING = 'reading',
  UNAVAILABLE = 'unavailable',
  NO_PROFILE = 'no_profile',
  BAD_CEDULA = 'bad_cedula',
  NEEDS_MARK = 'needs_mark',
  OFFLINE = 'offline',
  CLOSED = 'closed',
  FORM = 'form',
}

export function claimStageOf(state: {
  consentReady: boolean;
  /** Undefined while the profile is being read; null when there is none. */
  profile: ClaimProfile | null | undefined;
  /** False only when the phone says it has no network. */
  online: boolean | null;
  /** False when the server says claims are closed or no consent text is published; true or unknown otherwise. */
  claimsCanBeMade?: boolean;
}): ClaimStage {
  const { profile } = state;
  if (!state.consentReady) return ClaimStage.UNAVAILABLE;
  if (profile === undefined) return ClaimStage.READING;
  if (profile === null) return ClaimStage.NO_PROFILE;
  if (profile.cedulaLast4 === null) return ClaimStage.BAD_CEDULA;
  if (!profile.markedToday) return ClaimStage.NEEDS_MARK;
  if (state.online === false) return ClaimStage.OFFLINE;
  if (state.claimsCanBeMade === false) return ClaimStage.CLOSED;
  return ClaimStage.FORM;
}

const REFUSAL_LINE: Record<ClaimRefusal, string> = {
  [ClaimRefusal.UNKNOWN_CODE]: CLAIM_REFUSAL_TEXTS.unknownCode,
  [ClaimRefusal.CHECK_DATA]: CLAIM_REFUSAL_TEXTS.checkData,
  [ClaimRefusal.CONSENT_OUTDATED]: CLAIM_REFUSAL_TEXTS.consentOutdated,
  [ClaimRefusal.CONSENT_MISSING]: CLAIM_REFUSAL_TEXTS.consentMissing,
  [ClaimRefusal.ALREADY_PENDING]: CLAIM_REFUSAL_TEXTS.alreadyPending,
  [ClaimRefusal.TOO_MANY_TODAY]: CLAIM_REFUSAL_TEXTS.tooManyToday,
  [ClaimRefusal.TOO_MANY_CODES]: CLAIM_REFUSAL_TEXTS.tooManyCodes,
  [ClaimRefusal.QUEUE_FULL]: CLAIM_REFUSAL_TEXTS.queueFull,
  [ClaimRefusal.CLOSED]: CLAIM_REFUSAL_TEXTS.closed,
  [ClaimRefusal.NOT_ALLOWED]: CLAIM_REFUSAL_TEXTS.notAllowed,
  [ClaimRefusal.OFFLINE]: CLAIM_REFUSAL_TEXTS.offline,
  [ClaimRefusal.OTHER]: CLAIM_REFUSAL_TEXTS.other,
};

export function refusalLine(refusal: ClaimRefusal): string {
  return REFUSAL_LINE[refusal];
}

const DEVICE_LINE: Record<DeviceFailure, string> = {
  [DeviceFailure.CAPTCHA]: DEVICE_FAILURE_TEXTS.captcha,
  [DeviceFailure.RATE_LIMITED]: DEVICE_FAILURE_TEXTS.rateLimited,
  [DeviceFailure.CLOSED]: DEVICE_FAILURE_TEXTS.closed,
  [DeviceFailure.UNAVAILABLE]: DEVICE_FAILURE_TEXTS.unavailable,
  [DeviceFailure.OFFLINE]: DEVICE_FAILURE_TEXTS.offline,
  [DeviceFailure.OTHER]: DEVICE_FAILURE_TEXTS.other,
};

export function deviceFailureLine(failure: DeviceFailure): string {
  return DEVICE_LINE[failure];
}
