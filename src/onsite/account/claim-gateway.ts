/**
 * The claim on the wire (`/api/auth/native/claim`, `/claim/cancel`,
 * `/claim-status`), and the only file that knows how the server words its
 * refusals. The server says 204 for a claim it received — whether or not the
 * cédula is known to it — and refuses with a status and a sentence; each
 * refusal is read here into one `ClaimRefusal` the screens have words for.
 * Nothing a person typed or read from her profile is logged or kept here.
 */
import { z } from 'zod';
import { AppError, normalizeError } from '~/core/errors';
import type { AccountStatus, ClaimableRole } from '~/features/people/types';
import { SUBMIT_REQUEST_TIMEOUT_MS } from '~/features/reports/outbox-timeouts';
import { readAccount } from '../auth/session-kind';
import { HttpMethod } from '../net/api';
import type { OnsiteApi } from '../net/api';

enum ClaimEndpoint {
  CLAIM = '/api/auth/native/claim',
  CANCEL = '/api/auth/native/claim/cancel',
  STATUS = '/api/auth/native/claim-status',
}

/** What the screen sends: digits of the cédula (`normalizeCedula`), the profile's name, and what the person typed or chose. */
export interface ClaimRequest {
  cedula: string;
  name: string;
  company: string;
  role: ClaimableRole;
  /** The site's join code as typed: the server reads it without case, spaces or hyphens. */
  code: string;
  consentVersion: string;
}

/** Why a claim was not taken, in the words the screen has a state for. */
export enum ClaimRefusal {
  /** The code names no site. Says nothing about any cédula. */
  UNKNOWN_CODE = 'unknown_code',
  /** The data cannot be taken as it is (one answer for every cause). */
  CHECK_DATA = 'check_data',
  /** The authorization text changed since this version of the app: update and accept again. */
  CONSENT_OUTDATED = 'consent_outdated',
  /** Legal's text is not published yet. */
  CONSENT_MISSING = 'consent_missing',
  ALREADY_PENDING = 'already_pending',
  TOO_MANY_TODAY = 'too_many_today',
  TOO_MANY_CODES = 'too_many_codes',
  QUEUE_FULL = 'queue_full',
  /** Claims are not being received yet. */
  CLOSED = 'closed',
  /** The account holds a role already, or may not ask. */
  NOT_ALLOWED = 'not_allowed',
  OFFLINE = 'offline',
  OTHER = 'other',
}

export type ClaimAnswer =
  | { received: true }
  | { received: false; refusal: ClaimRefusal };

/**
 * The sentences of `web/server/utils/claim-outcome.ts` that tell two refusals
 * of one HTTP status apart. A test reads that file and fails when one of them
 * changes there.
 */
export const SERVER_PHRASES = {
  unknownProject: 'Esa obra o ese código no existen',
  consentNotPublished: 'La autorización de datos aún no está publicada',
  consentChanged: 'La autorización de datos cambió',
  alreadyPending: 'Ya tienes una solicitud esperando aprobación',
  tooManyCodes: 'Escribiste varios códigos de obra incorrectos',
  queueFull: 'Hay muchas solicitudes en esa obra',
} as const;

const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_UNAVAILABLE = 503;

const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';
/** A small call: the claim is one row, the status one word. */
const CLAIM_TIMEOUT_MS = SUBMIT_REQUEST_TIMEOUT_MS;

const StatusSchema = z.object({ account: z.string().nullable() });

function refusalOf(err: unknown): ClaimRefusal {
  const error = err instanceof AppError ? err : normalizeError(err);
  if (error.code === 'NETWORK') return ClaimRefusal.OFFLINE;
  const said = (phrase: string) => error.message.includes(phrase);
  switch (error.context?.httpStatus) {
    case HTTP_BAD_REQUEST:
      return said(SERVER_PHRASES.unknownProject)
        ? ClaimRefusal.UNKNOWN_CODE
        : ClaimRefusal.CHECK_DATA;
    case HTTP_FORBIDDEN:
      return ClaimRefusal.NOT_ALLOWED;
    case HTTP_CONFLICT:
      if (said(SERVER_PHRASES.alreadyPending)) {
        return ClaimRefusal.ALREADY_PENDING;
      }
      return said(SERVER_PHRASES.consentChanged)
        ? ClaimRefusal.CONSENT_OUTDATED
        : ClaimRefusal.OTHER;
    case HTTP_TOO_MANY_REQUESTS:
      if (said(SERVER_PHRASES.tooManyCodes)) return ClaimRefusal.TOO_MANY_CODES;
      return said(SERVER_PHRASES.queueFull)
        ? ClaimRefusal.QUEUE_FULL
        : ClaimRefusal.TOO_MANY_TODAY;
    case HTTP_UNAVAILABLE:
      return said(SERVER_PHRASES.consentNotPublished)
        ? ClaimRefusal.CONSENT_MISSING
        : ClaimRefusal.CLOSED;
    default:
      return ClaimRefusal.OTHER;
  }
}

export interface ClaimGateway {
  /** Sends the claim. Never throws for a refusal: it answers with it. */
  submit(request: ClaimRequest): Promise<ClaimAnswer>;
  /** «Corregir mis datos»: withdraws the pending claim. Throws an `AppError` when it could not. */
  cancel(): Promise<void>;
  /** Where the account stands; null when the server cannot say. Throws an `AppError` when it could not ask. */
  status(): Promise<AccountStatus | null>;
}

export function createClaimGateway(api: OnsiteApi): ClaimGateway {
  return {
    async submit(request) {
      try {
        await api.request<unknown>(ClaimEndpoint.CLAIM, {
          method: HttpMethod.POST,
          body: { ...request },
          timeoutMs: CLAIM_TIMEOUT_MS,
        });
        return { received: true };
      } catch (err) {
        return { received: false, refusal: refusalOf(err) };
      }
    },

    async cancel() {
      await api.request<unknown>(ClaimEndpoint.CANCEL, {
        method: HttpMethod.POST,
        body: {},
        timeoutMs: CLAIM_TIMEOUT_MS,
      });
    },

    async status() {
      const raw = await api.request<unknown>(ClaimEndpoint.STATUS, {
        timeoutMs: CLAIM_TIMEOUT_MS,
      });
      const parsed = StatusSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
      }
      return readAccount(parsed.data.account);
    },
  };
}
