/**
 * The person's one project, read as the web reads it (`useProjects` and its
 * index page): `GET /api/projects` answers the projects the person is
 * assigned to, and only a list of exactly one is an answer — a copy with
 * several is not used until the server says which. Kept on the phone, with
 * whose it is, so the reporter's home opens without signal; a copy of someone
 * else is never read. Without signal the call fails and the copy stays.
 */
import { AppError } from '~/core/errors';
import { ReportsEndpoint } from '~/features/reports/endpoints';
import { SUBMIT_REQUEST_TIMEOUT_MS } from '~/features/reports/outbox-timeouts';
import type { Project } from '~/features/reports/types';
import { OnsiteStorageKey } from '../auth/profile-cache';
import type { KeyValueStore } from '../auth/profile-cache';
import type { OnsiteApi } from '../net/api';

const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';

/** What the home needs of the project: its id (where captures are filed), code and name. */
export type HomeProject = Pick<Project, 'id' | 'code' | 'name'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asProject(value: unknown): HomeProject | null {
  if (!isRecord(value)) return null;
  const { id, code, name } = value;
  if (typeof id !== 'string' || id === '') return null;
  if (typeof code !== 'string' || typeof name !== 'string') return null;
  return { id, code, name };
}

/**
 * The person's project from the server's list: the one when there is exactly
 * one, null when there is none or several. A list that cannot be read is
 * `undefined` — not an answer, so the copy on the phone stays.
 */
export function theProjectIn(raw: unknown): HomeProject | null | undefined {
  if (!Array.isArray(raw)) return undefined;
  const projects = raw.map(asProject);
  if (projects.some(project => project === null)) return undefined;
  return projects.length === 1 ? projects[0] : null;
}

/** Asks the server, as `userId` and only as them. Rejects without signal, or when the answer is unreadable. */
export async function fetchMyProject(
  api: OnsiteApi,
  userId: string,
): Promise<HomeProject | null> {
  const raw = await api.request<unknown>(ReportsEndpoint.PROJECTS, {
    timeoutMs: SUBMIT_REQUEST_TIMEOUT_MS,
    sentAs: userId,
  });
  const project = theProjectIn(raw);
  if (project === undefined) {
    throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
  }
  return project;
}

export interface MyProjectCache {
  /** The copy for `userId`; null when there is none, or it is someone else's. */
  read(userId: string): Promise<HomeProject | null>;
  write(userId: string, project: HomeProject | null): Promise<void>;
}

export function createMyProjectCache(storage: KeyValueStore): MyProjectCache {
  return {
    async read(userId) {
      const raw = await storage.getItem(OnsiteStorageKey.MY_PROJECT);
      if (raw === null) return null;
      try {
        const value: unknown = JSON.parse(raw);
        if (!isRecord(value) || value.userId !== userId) return null;
        return asProject(value.project);
      } catch {
        return null;
      }
    },
    async write(userId, project) {
      await storage.setItem(
        OnsiteStorageKey.MY_PROJECT,
        JSON.stringify({ userId, project }),
      );
    },
  };
}
