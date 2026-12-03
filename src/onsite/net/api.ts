import { createFetch, FetchError } from 'ofetch';
import type { FetchResponse } from 'ofetch';
import type { ErrorCode } from '~/core/errors';
import { AppError, normalizeError } from '~/core/errors';
import RNFS from 'react-native-fs';
import { jwtClaims } from './jwt';

export enum HttpMethod {
  GET = 'GET',
  POST = 'POST',
  PUT = 'PUT',
  DELETE = 'DELETE',
}

const HTTP_UNAUTHORIZED = 401;
const HTTP_BAD_REQUEST = 400;

/** What a download that was answered with an error status means: the codes the rest of the app knows. */
function codeOfDownloadStatus(status: number): ErrorCode {
  if (status === HTTP_UNAUTHORIZED) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  return status >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST';
}
/** Compared lower-cased: HTTP header names are case-insensitive. */
const AUTHORIZATION_HEADER = 'authorization';
const MESSAGE_CANCELLED = 'Se canceló el envío. Se intentará de nuevo.';
const MESSAGE_NOT_THEIR_SESSION =
  'La sesión de este teléfono no es de quien grabó el reporte: no se envía.';
const MESSAGE_TOKEN_UNREADABLE =
  'Este teléfono no pudo leer de quién es la sesión: no se envía. Se intenta de nuevo.';

export interface TokenSource {
  accessToken(): Promise<string | null>;
  /** Renews once and returns the new access token, or null when the session is over. */
  refresh(): Promise<string | null>;
  /**
   * Changes whenever the person changes (sign-in, sign-out). A call that began
   * under one epoch never goes out under another: it would carry someone
   * else's token.
   */
  epoch(): number;
  /**
   * Whose a token's `sub` is, as the key everything personal is kept under: the person the account holds, for a
   * phone's own account; the `sub` itself for anyone else. A call meant for one person (`sentAs`) is checked
   * against this, so a report goes out under any account that person holds, and under nobody else's.
   */
  ownerOf?(sub: string): string;
}

export interface OnsiteRequest {
  method?: HttpMethod;
  body?: Record<string, unknown> | FormData;
  query?: Record<string, string | number>;
  /** A deadline for the whole call, kept even if the platform never settles the request (iOS uploads). */
  timeoutMs: number;
  /** How a call that ran out of time fails: NETWORK by default; the review uses SERVER_ERROR. */
  timeoutCode?: Extract<ErrorCode, 'NETWORK' | 'SERVER_ERROR'>;
  timeoutMessage?: string;
  /** Lets a queue cancel the call (on sign-out, say). It fails as NETWORK: retry later, nothing is lost. */
  signal?: AbortSignal;
  /**
   * The person this call may only go out as (a report's author). Before every
   * send — the first and the replay after a renewal — the token's own `sub`
   * must be this id; otherwise nothing is sent and the call fails as
   * UNAUTHORIZED (retry later). A token whose `sub` cannot be read is not sent.
   */
  sentAs?: string;
  /** Headers of the call's own (`If-None-Match`); the bearer token is always the client's. */
  headers?: Readonly<Record<string, string>>;
}

/** A call's answer with its status and headers: a 304 is an answer like a 200, with no body. */
export interface OnsiteResponse<T> {
  status: number;
  headers: Headers;
  body: T | undefined;
}

/** What a download is told: a deadline for the whole call, the run that may cancel it, the person it may only go out as. */
export interface OnsiteDownload {
  timeoutMs: number;
  signal?: AbortSignal;
  sentAs?: string;
}

/**
 * The platform's way of writing a response straight into a file (react-native-fs on the phone): the call, with
 * its headers, and a way to cancel it. What the tests replace.
 */
export type FileDownloader = (request: {
  fromUrl: string;
  toFile: string;
  headers: Record<string, string>;
}) => { promise: Promise<{ statusCode: number }>; cancel: () => void };

const rnfsDownloader: FileDownloader = request => {
  const { jobId, promise } = RNFS.downloadFile(request);
  return { promise, cancel: () => RNFS.stopDownload(jobId) };
};

export interface OnsiteApi {
  request<T>(path: string, init: OnsiteRequest): Promise<T>;
  /** The same call, with the same rules, answered with its status and headers (a conditional request). */
  requestRaw<T>(path: string, init: OnsiteRequest): Promise<OnsiteResponse<T>>;
  /**
   * Writes the answer of a GET to `toFile`, with the same rules as a call: the bearer token, one renewal then one
   * replay, the person it may only go out as (`sentAs`), a deadline, and the run's cancel. A photo is a file, not a
   * body to hold in memory.
   */
  download(path: string, toFile: string, init: OnsiteDownload): Promise<void>;
}

/**
 * Two guarantees are needed and each mechanism gives only one: `abort()` cancels
 * the request for real (no ghost duplicates after the caller saw a timeout), and
 * the race settles on schedule even if the platform never acknowledges the abort
 * (`src/facial/services/BackendService.ts`, `fetchWithTimeout`).
 */
export function withDeadline<T>(
  work: (signal: AbortSignal) => Promise<T>,
  ms: number,
  onTimeout: () => AppError,
  cancel?: AbortSignal,
): Promise<T> {
  if (cancel?.aborted)
    return Promise.reject(new AppError('NETWORK', MESSAGE_CANCELLED));
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onCancel: (() => void) | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(onTimeout());
    }, ms);
    if (cancel) {
      onCancel = () => {
        controller.abort();
        reject(new AppError('NETWORK', MESSAGE_CANCELLED));
      };
      cancel.addEventListener('abort', onCancel);
    }
  });
  return Promise.race([work(controller.signal), deadline]).finally(() => {
    clearTimeout(timer);
    if (cancel && onCancel) cancel.removeEventListener('abort', onCancel);
  });
}

/**
 * `normalizeError` keeps the original `FetchError` as `cause`, and that one
 * holds the request it came from: the `Authorization` header and, for a
 * renewal, the refresh token in the body. `logger.error` prints the whole
 * error, so what leaves this module is the code, the message and the context
 * (method, URL, status: no headers), never the cause.
 */
export function scrubError(err: unknown): AppError {
  const error = normalizeError(err);
  return new AppError(error.code, error.message, { context: error.context });
}

function isUnauthorized(err: unknown): boolean {
  return (
    err instanceof FetchError && err.response?.status === HTTP_UNAUTHORIZED
  );
}

export function createOnsiteApi(deps: {
  baseUrl: string;
  tokens: TokenSource;
  fetchImpl?: typeof fetch;
  downloader?: FileDownloader;
}): OnsiteApi {
  const { fetchImpl, tokens } = deps;
  const downloader = deps.downloader ?? rnfsDownloader;
  // `credentials: 'omit'`: on the server a cookie wins over the bearer, so no
  // cookie from the platform's HTTP stack may ever ride along.
  const client = createFetch({
    fetch: (input, init) => (fetchImpl ?? fetch)(input, init),
  }).create({ baseURL: deps.baseUrl, credentials: 'omit', retry: 0 });

  async function send<T>(
    path: string,
    init: OnsiteRequest,
    accessToken: string,
    signal: AbortSignal,
  ): Promise<FetchResponse<T>> {
    // The caller's headers first, without any spelling of `Authorization`:
    // the token on the wire is always the one checked here.
    const own = Object.fromEntries(
      Object.entries(init.headers ?? {}).filter(
        ([name]) => name.toLowerCase() !== AUTHORIZATION_HEADER,
      ),
    );
    return client.raw<T>(path, {
      method: init.method ?? HttpMethod.GET,
      body: init.body,
      query: init.query,
      headers: { ...own, Authorization: `Bearer ${accessToken}` },
      signal,
    });
  }

  /**
   * The ONE rule for «only as whom»: read from the token itself, right before it is put on the wire, translated to the
   * owner key by the session (a phone's own account is its person), and compared with the key the caller was given.
   * A token whose person cannot be read is not someone else's: it is its own failure (UNAUTHORIZED all the same, so the
   * run stops and retries later). Requests and downloads both go through here, so they cannot diverge.
   */
  function checkSentAs(token: string, sentAs: string | undefined): void {
    if (sentAs === undefined) return;
    const sub = jwtClaims(token)?.sub;
    if (typeof sub !== 'string') {
      throw new AppError('UNAUTHORIZED', MESSAGE_TOKEN_UNREADABLE);
    }
    if ((tokens.ownerOf?.(sub) ?? sub) !== sentAs) {
      throw new AppError('UNAUTHORIZED', MESSAGE_NOT_THEIR_SESSION);
    }
  }

  async function attempt<T>(
    path: string,
    init: OnsiteRequest,
    signal: AbortSignal,
  ): Promise<FetchResponse<T>> {
    const epoch = tokens.epoch();
    // Another person signed in while this call waited: its token is not ours to send.
    const sameEpoch = () => {
      if (tokens.epoch() !== epoch) throw new AppError('UNAUTHORIZED');
    };
    const sentAsAsked = (token: string) => checkSentAs(token, init.sentAs);
    const used = await tokens.accessToken();
    sameEpoch();
    if (!used) throw new AppError('UNAUTHORIZED');
    sentAsAsked(used);
    try {
      return await send<T>(path, init, used, signal);
    } catch (err) {
      if (!isUnauthorized(err)) throw err;
    }
    sameEpoch();
    // Another call may have renewed while this one was in flight: if the
    // current token is not the one that was refused, replay with it instead of
    // spending the refresh token a second time.
    const current = await tokens.accessToken();
    sameEpoch();
    const next = current && current !== used ? current : await tokens.refresh();
    sameEpoch();
    if (!next) throw new AppError('UNAUTHORIZED');
    sentAsAsked(next);
    return send<T>(path, init, next, signal);
  }

  async function call<T>(
    path: string,
    init: OnsiteRequest,
  ): Promise<FetchResponse<T>> {
    try {
      return await withDeadline(
        signal => attempt<T>(path, init, signal),
        init.timeoutMs,
        () => new AppError(init.timeoutCode ?? 'NETWORK', init.timeoutMessage),
        init.signal,
      );
    } catch (err) {
      throw scrubError(err);
    }
  }

  /** One download under `token`, cancelled with `signal`. A refusal is an `AppError` of the status it answered. */
  async function downloadWith(
    path: string,
    toFile: string,
    token: string,
    signal: AbortSignal,
  ): Promise<void> {
    const { promise, cancel } = downloader({
      fromUrl: `${deps.baseUrl}${path}`,
      toFile,
      headers: { Authorization: `Bearer ${token}` },
    });
    const stop = () => cancel();
    signal.addEventListener('abort', stop);
    try {
      const { statusCode } = await promise;
      if (statusCode >= HTTP_BAD_REQUEST) {
        throw new AppError(codeOfDownloadStatus(statusCode));
      }
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  async function downloadAttempt(
    path: string,
    toFile: string,
    init: OnsiteDownload,
    signal: AbortSignal,
  ): Promise<void> {
    const epoch = tokens.epoch();
    const sameEpoch = () => {
      if (tokens.epoch() !== epoch) throw new AppError('UNAUTHORIZED');
    };
    const sentAsAsked = (token: string) => checkSentAs(token, init.sentAs);
    const used = await tokens.accessToken();
    sameEpoch();
    if (!used) throw new AppError('UNAUTHORIZED');
    sentAsAsked(used);
    try {
      return await downloadWith(path, toFile, used, signal);
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'UNAUTHORIZED') throw err;
    }
    sameEpoch();
    const current = await tokens.accessToken();
    sameEpoch();
    const next = current && current !== used ? current : await tokens.refresh();
    sameEpoch();
    if (!next) throw new AppError('UNAUTHORIZED');
    sentAsAsked(next);
    return downloadWith(path, toFile, next, signal);
  }

  return {
    async download(path, toFile, init) {
      try {
        await withDeadline(
          signal => downloadAttempt(path, toFile, init, signal),
          init.timeoutMs,
          () => new AppError('NETWORK'),
          init.signal,
        );
      } catch (err) {
        throw scrubError(err);
      }
    },

    async request<T>(path: string, init: OnsiteRequest): Promise<T> {
      // As ofetch's plain call returns it: the parsed body.
      return (await call<T>(path, init))._data as T;
    },

    async requestRaw<T>(
      path: string,
      init: OnsiteRequest,
    ): Promise<OnsiteResponse<T>> {
      const response = await call<T>(path, init);
      return {
        status: response.status,
        headers: response.headers,
        body: response._data,
      };
    },
  };
}
