/**
 * Whether claims can be made at all, asked before an anonymous account is
 * created for nothing (`GET /api/auth/native/config`: open to anyone, cacheable
 * for 30 s, two booleans and nothing else). The answer is read here and only
 * here, validated, and kept in memory for the same 30 s.
 */
import { createFetch } from 'ofetch';
import { z } from 'zod';
import { AppError, normalizeError } from '~/core/errors';
import { scrubError, withDeadline } from '../net/api';

const CONFIG_PATH = '/api/auth/native/config';
const CONFIG_TIMEOUT_MS = 10_000;
/** The server lets the answer be kept this long, and so does the phone. */
export const AVAILABILITY_CACHE_MS = 30_000;

export interface ClaimAvailability {
  claimsOpen: boolean;
  consentPublished: boolean;
}

export interface ClaimAvailabilityReader {
  /** Throws an `AppError` (`NETWORK` without signal) when it could not ask; the caller never treats that as «closed». */
  read(): Promise<ClaimAvailability>;
}

const ConfigSchema = z.object({
  claimsOpen: z.boolean(),
  consentPublished: z.boolean(),
});

/** Claims can be made when they are open and legal's text is published. */
export function claimsCanBeMade(availability: ClaimAvailability): boolean {
  return availability.claimsOpen && availability.consentPublished;
}

export function createClaimAvailability(deps: {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): ClaimAvailabilityReader {
  const now = deps.now ?? Date.now;
  const client = createFetch({
    fetch: (input, init) => (deps.fetchImpl ?? fetch)(input, init),
  }).create({ baseURL: deps.baseUrl, credentials: 'omit', retry: 0 });
  let kept: { at: number; value: ClaimAvailability } | null = null;
  return {
    async read() {
      if (kept !== null && now() - kept.at < AVAILABILITY_CACHE_MS) {
        return kept.value;
      }
      let raw: unknown;
      try {
        raw = await withDeadline(
          signal => client<unknown>(CONFIG_PATH, { signal }),
          CONFIG_TIMEOUT_MS,
          () => new AppError('NETWORK'),
        );
      } catch (err) {
        throw scrubError(normalizeError(err));
      }
      const parsed = ConfigSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AppError(
          'SERVER_ERROR',
          'La respuesta del servidor no es válida.',
        );
      }
      kept = { at: now(), value: parsed.data };
      return parsed.data;
    },
  };
}
