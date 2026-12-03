/**
 * «Cómo va la obra» on the wire (`GET /api/projects/:id/schedule`), and the only file of the phone that knows its
 * shape: the answer is read as `unknown`, narrowed here and mapped to the app's own `ProjectSchedule`. It is asked
 * as the person and only as her (`sentAs`), for the obra she works on. An answer that is not a schedule of that obra
 * is refused whole: the phone never shows numbers of another obra, nor ones the server did not give.
 */
import { z } from 'zod';
import { AppError } from '~/core/errors';
import { projectSchedulePath } from '~/features/reports/endpoints';
import { MilestoneStatus } from '~/features/schedule/types';
import type { ProjectSchedule } from '~/features/schedule/types';
import type { OnsiteApi } from '../net/api';

/** A small GET, as the project's. */
const SCHEDULE_TIMEOUT_MS = 15_000;
const MESSAGE_MALFORMED = 'La respuesta del servidor no es válida.';

/** What the server already caps (`solarverso.ts`): the phone does not take more than it. */
const NAME_MAX = 120;
const EDT_MAX = 24;
const SUPPLY_TEXT_MAX = 240;
const MAX_ACTIVITIES = 200;
const MAX_SUPPLIES = 60;

const Percent = z.number().finite().nullable();

/** A schedule as the server answers, and as the copy on the phone is read: the same shape both times. */
export const ProjectScheduleSchema = z.object({
  projectId: z.string().min(1),
  progress: Percent,
  milestones: z.array(
    z.object({
      name: z.string(),
      progress: Percent,
      expected: Percent,
      delta: Percent,
      status: z.enum(MilestoneStatus),
      // A copy kept on the phone before these were sent still reads: as no date and not delayed.
      plannedEnd: z.string().nullable().default(null),
      projectedEnd: z.string().nullable().default(null),
      delayed: z.boolean().default(false),
    }),
  ),
  activities: z
    .array(
      z.object({
        name: z.string().max(NAME_MAX),
        edt: z.string().max(EDT_MAX),
        progress: z.number().finite().min(0).max(100),
      }),
    )
    .max(MAX_ACTIVITIES)
    .default([]),
  plannedOperationDate: z.string().nullable().default(null),
  supplies: z
    .array(
      z.object({
        name: z.string().max(NAME_MAX),
        text: z.string().max(SUPPLY_TEXT_MAX),
      }),
    )
    .max(MAX_SUPPLIES)
    .default([]),
  syncedAt: z.string().nullable(),
});

/** The schedule of `projectId`. Rejects without signal, or when the answer is not that obra's schedule. */
export async function fetchMySchedule(
  api: OnsiteApi,
  userId: string,
  projectId: string,
): Promise<ProjectSchedule> {
  const raw = await api.request<unknown>(projectSchedulePath(projectId), {
    timeoutMs: SCHEDULE_TIMEOUT_MS,
    sentAs: userId,
  });
  const parsed = ProjectScheduleSchema.safeParse(raw);
  if (!parsed.success || parsed.data.projectId !== projectId) {
    throw new AppError('SERVER_ERROR', MESSAGE_MALFORMED);
  }
  return parsed.data;
}
