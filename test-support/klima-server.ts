/**
 * Klima's four report routes, as `fetch` sees them, for the outbox tests that
 * go through the real native client and gateway: idempotent like the real
 * server (one copy per id from the phone, one post per report), reading the
 * person from the bearer token, and scriptable call by call — answer, refuse,
 * hang until the phone gives up, or "kill" the phone at a chosen boundary.
 *
 * Also: a session that hands out JWTs of a chosen person (the client reads
 * their `sub`), and React Native's FormData for the multipart body.
 */
import fs from 'fs';
import type { TokenSource } from '../src/onsite/net/api';
import { REVIEWED_OUTCOME } from './outbox-rules';
import { pathOf } from './sqlite-phone';

export const KLIMA_URL = 'https://onsite.test';

export enum Step {
  SUBMIT = 'submit',
  UPLOAD = 'upload',
  REVIEW = 'review',
  PUBLISH = 'publish',
}

export interface ServerCall {
  step: Step;
  reportId: string;
  mediaId: string | null;
  /** Who the bearer token says is calling; null without one. */
  sub: string | null;
  signal: AbortSignal | null;
}

/** What a scripted call does. `apply` performs what the server does for it (idempotently). */
export type Handler = (call: ServerCall, apply: () => void) => Promise<Response>;

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** The server's refusal, as `apiError` writes it. */
export function refused(status: number, code: string): Response {
  return json(status, { status: code, message: `refused: ${code}` });
}

/** An answer that never comes: only the phone's deadline or abort ends it. */
export function never(call: ServerCall): Promise<Response> {
  return new Promise((_, reject) => {
    call.signal?.addEventListener('abort', () =>
      reject(new Error('The request was aborted.')),
    );
  });
}

/** A token for `sub` the client can read; `n` tells two tokens of one person apart. */
export function tokenOf(sub: string, n = 1): string {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part({ sub, n })}.sig`;
}

function subOf(authorization: string | null): string | null {
  const token = authorization?.replace(/^Bearer /, '');
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    );
    return typeof claims === 'object' &&
      claims !== null &&
      'sub' in claims &&
      typeof claims.sub === 'string'
      ? claims.sub
      : null;
  } catch {
    return null;
  }
}

interface RNPart {
  fieldName: string;
  string?: string;
  uri?: string;
}

function partsOf(body: unknown): RNPart[] {
  if (
    typeof body === 'object' &&
    body !== null &&
    'getParts' in body &&
    typeof body.getParts === 'function'
  ) {
    return body.getParts() as RNPart[];
  }
  throw new Error('An upload must be a React Native multipart body.');
}

export function fakeKlimaServer() {
  /** Report id → who saved it. */
  const reports = new Map<string, string>();
  /** Media id → how many times its file arrived (kept once). */
  const media = new Map<string, number>();
  /** Report ids posted to their thread, once each. */
  const posted = new Set<string>();
  const calls: ServerCall[] = [];
  const once: Array<{ step: Step; handler: Handler }> = [];
  const always = new Map<Step, Handler>();

  function stepOf(path: string): { step: Step; reportId: string } {
    const match = /^\/api\/reports(?:\/([^/]+)\/(media|review|publish))?$/.exec(
      path,
    );
    if (!match) throw new Error(`Unknown route ${path}`);
    const [, reportId, action] = match;
    if (!action) return { step: Step.SUBMIT, reportId: '' };
    const steps: Record<string, Step> = {
      media: Step.UPLOAD,
      review: Step.REVIEW,
      publish: Step.PUBLISH,
    };
    return { step: steps[action], reportId };
  }

  async function fetchImpl(
    input: unknown,
    init: RequestInit = {},
  ): Promise<Response> {
    const url = new URL(String(input));
    const { step, reportId: fromPath } = stepOf(url.pathname);
    const sub = subOf(new Headers(init.headers).get('authorization'));
    let reportId = fromPath;
    let mediaId: string | null = null;
    let fileUri: string | null = null;
    if (step === Step.SUBMIT) {
      reportId = JSON.parse(String(init.body)).id;
    }
    if (step === Step.UPLOAD) {
      const parts = partsOf(init.body);
      mediaId = parts.find(part => part.fieldName === 'id')?.string ?? null;
      fileUri = parts.find(part => part.fieldName === 'file')?.uri ?? null;
    }
    const call: ServerCall = {
      step,
      reportId,
      mediaId,
      sub,
      signal: init.signal ?? null,
    };
    calls.push(call);

    const apply = () => {
      if (step === Step.SUBMIT && !reports.has(reportId)) {
        reports.set(reportId, sub ?? '');
      }
      if (step === Step.UPLOAD && mediaId) {
        // What is sent is the stored file itself, readable where the store said.
        if (!fileUri || !fs.existsSync(pathOf(fileUri))) {
          throw new Error(`The upload of ${mediaId} names no file on disk.`);
        }
        media.set(mediaId, (media.get(mediaId) ?? 0) + 1);
      }
      if (step === Step.PUBLISH) posted.add(reportId);
    };
    const index = once.findIndex(item => item.step === step);
    const handler =
      index >= 0 ? once.splice(index, 1)[0].handler : always.get(step);
    if (handler) return handler(call, apply);
    apply();
    return step === Step.REVIEW
      ? json(200, REVIEWED_OUTCOME)
      : step === Step.PUBLISH
      ? json(200, { outcome: 'posted' })
      : new Response(null, { status: 204 });
  }

  return {
    fetch: fetchImpl as unknown as typeof fetch,
    reports,
    media,
    posted,
    calls,
    /** The next call to `step` is handled by `handler`. */
    once(step: Step, handler: Handler): void {
      once.push({ step, handler });
    },
    /** Every call to `step` is handled by `handler` (after any `once`). */
    always(step: Step, handler: Handler): void {
      always.set(step, handler);
    },
  };
}

export type KlimaServer = ReturnType<typeof fakeKlimaServer>;

/**
 * The session as the outbox sees it: who is signed in (what the app's state
 * says), the tokens the Keychain holds, and the epoch that changes with every
 * sign-in and sign-out.
 */
export function fakeSession(person: string | null) {
  let signedIn = person;
  let tokenSub = person;
  let epoch = 0;
  let version = 1;
  const tokens: TokenSource = {
    accessToken: async () => (tokenSub ? tokenOf(tokenSub, version) : null),
    refresh: jest.fn(async () => {
      if (!tokenSub) return null;
      version += 1;
      return tokenOf(tokenSub, version);
    }),
    epoch: () => epoch,
  };
  return {
    tokens,
    owner: () => signedIn,
    signOut(): void {
      epoch += 1;
      signedIn = null;
      tokenSub = null;
    },
    signIn(next: string): void {
      epoch += 1;
      signedIn = next;
      tokenSub = next;
    },
    /** The Keychain holds someone else's token while the app still names the person. */
    holdTokenOf(sub: string): void {
      tokenSub = sub;
    },
  };
}

export type FakeSession = ReturnType<typeof fakeSession>;

/** React Native's FormData for the suite: a part can be a file by its URI. */
export function installReactNativeFormData(): void {
  const RNFormData = jest.requireActual<{ default: typeof FormData }>(
    'react-native/Libraries/Network/FormData',
  ).default;
  const original = globalThis.FormData;
  beforeAll(() => {
    globalThis.FormData = RNFormData;
  });
  afterAll(() => {
    globalThis.FormData = original;
  });
}
