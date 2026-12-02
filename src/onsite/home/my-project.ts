/**
 * The person's one project, read as the web reads it (`useProjects` and its
 * index page): `GET /api/projects` answers the projects the person is
 * assigned to, and only a list of exactly one is an answer — a copy with
 * several is not used until the server says which. Kept on the phone, with
 * whose it is, so the reporter's home opens without signal; a copy of someone
 * else is never read, and it is removed when its owner signs out or someone
 * else signs in. Without signal the call fails and the copy stays.
 *
 * In AsyncStorage for now (the controller's ruling, review I5): T2.11 moves it
 * to `onsite_kv` together with «¿Cuál es tu obra?».
 */
import { AppError } from '~/core/errors';
import { ReportsEndpoint } from '~/features/reports/endpoints';
import type { Project } from '~/features/reports/types';
import { OnsiteStorageKey } from '../auth/profile-cache';
import type { KeyValueStore } from '../auth/profile-cache';
import type { OnsiteApi } from '../net/api';

const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';
/** A small GET the home waits for when the phone has no copy: shorter than a report's request. */
const PROJECTS_REQUEST_TIMEOUT_MS = 15_000;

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
    timeoutMs: PROJECTS_REQUEST_TIMEOUT_MS,
    sentAs: userId,
  });
  const project = theProjectIn(raw);
  if (project === undefined) {
    throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
  }
  return project;
}

interface MyProjectCache {
  /**
   * What the server last said for `userId`: their project, or null when it
   * said there is none. `undefined` when there is no copy of theirs — and a
   * copy of someone else, or a damaged one, is removed on the way.
   */
  read(userId: string): Promise<HomeProject | null | undefined>;
  write(userId: string, project: HomeProject | null): Promise<void>;
  /** The copy goes (its owner signed out). */
  clear(): Promise<void>;
}

export function createMyProjectCache(storage: KeyValueStore): MyProjectCache {
  return {
    async read(userId) {
      const raw = await storage.getItem(OnsiteStorageKey.MY_PROJECT);
      if (raw === null) return undefined;
      let value: unknown = null;
      try {
        value = JSON.parse(raw);
      } catch {
        value = null;
      }
      if (!isRecord(value) || value.userId !== userId) {
        await storage.removeItem(OnsiteStorageKey.MY_PROJECT);
        return undefined;
      }
      if (value.project === null) return null;
      return asProject(value.project) ?? undefined;
    },
    async write(userId, project) {
      await storage.setItem(
        OnsiteStorageKey.MY_PROJECT,
        JSON.stringify({ userId, project }),
      );
    },
    clear: () => storage.removeItem(OnsiteStorageKey.MY_PROJECT),
  };
}
