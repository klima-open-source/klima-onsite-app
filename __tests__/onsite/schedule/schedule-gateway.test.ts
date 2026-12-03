/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { MilestoneStatus } from '~/features/schedule/types';
import { fetchMySchedule } from '../../../src/onsite/schedule/schedule-gateway';
import type { OnsiteApi } from '../../../src/onsite/net/api';

const PROJECT = '2b3c4d5e-6f70-4812-9a3b-4c5d6e7f8091';
const ANSWER = {
  projectId: PROJECT,
  progress: 61.5,
  syncedAt: '2026-12-02T15:00:00.000Z',
  milestones: [
    {
      name: 'Cableado',
      progress: 25,
      expected: 50,
      delta: -25,
      status: MilestoneStatus.BEHIND,
      plannedEnd: '2026-12-10',
      projectedEnd: '2027-01-05',
      delayed: true,
    },
  ],
  activities: [{ name: 'Cimentaciones', edt: '6.1.6', progress: 39 }],
  plannedOperationDate: '2027-03-04',
  supplies: [
    { name: 'Paneles', text: 'En zona franca, llegada al proyecto 2026-12-04' },
  ],
};

function apiAnswering(answer: unknown) {
  const request = jest.fn().mockResolvedValue(answer);
  return { api: { request } as unknown as OnsiteApi, request };
}

describe('the schedule on the wire', () => {
  it('asks for her obra, as her and only as her', async () => {
    const { api, request } = apiAnswering(ANSWER);
    await expect(fetchMySchedule(api, 'persona-1', PROJECT)).resolves.toEqual(
      ANSWER,
    );
    expect(request).toHaveBeenCalledWith(
      `/api/projects/${PROJECT}/schedule`,
      expect.objectContaining({ sentAs: 'persona-1' }),
    );
  });

  it('takes a milestone without numbers: no plan is an answer, not a failure', async () => {
    const noPlan = {
      ...ANSWER,
      milestones: [
        {
          name: 'Hincado',
          progress: 10,
          expected: null,
          delta: null,
          status: MilestoneStatus.NO_PLAN,
          plannedEnd: null,
          projectedEnd: null,
          delayed: false,
        },
      ],
    };
    const { api } = apiAnswering(noPlan);
    await expect(fetchMySchedule(api, 'p', PROJECT)).resolves.toEqual(noPlan);
  });

  it('reads an answer without the new parts (an older server, a copy kept before them) as none of them', async () => {
    const { projectId, progress, syncedAt } = ANSWER;
    const old = {
      projectId,
      progress,
      syncedAt,
      milestones: [
        {
          name: 'Cableado',
          progress: 25,
          expected: 50,
          delta: -25,
          status: MilestoneStatus.BEHIND,
        },
      ],
    };
    const { api } = apiAnswering(old);
    await expect(fetchMySchedule(api, 'p', PROJECT)).resolves.toEqual({
      ...old,
      milestones: [
        {
          ...old.milestones[0],
          plannedEnd: null,
          projectedEnd: null,
          delayed: false,
        },
      ],
      activities: [],
      plannedOperationDate: null,
      supplies: [],
    });
  });

  it.each([
    [
      'an activity with a percentage past 100',
      { ...ANSWER, activities: [{ name: 'X', edt: '1', progress: 130 }] },
    ],
    ['a supply with no text', { ...ANSWER, supplies: [{ name: 'Paneles' }] }],
    [
      'a supply text past what the server keeps',
      { ...ANSWER, supplies: [{ name: 'Paneles', text: 'x'.repeat(241) }] },
    ],
    [
      'more supplies than the server keeps',
      {
        ...ANSWER,
        supplies: Array.from({ length: 61 }, (_, i) => ({
          name: `S${i}`,
          text: 'x',
        })),
      },
    ],
  ])('refuses %s whole', async (_name, answer) => {
    const { api } = apiAnswering(answer);
    await expect(fetchMySchedule(api, 'p', PROJECT)).rejects.toBeInstanceOf(
      AppError,
    );
  });

  it.each([
    ['nothing', null],
    [
      'a status the app does not know',
      { ...ANSWER, milestones: [{ ...ANSWER.milestones[0], status: 'late' }] },
    ],
    ['a number as text', { ...ANSWER, progress: '61' }],
    ['the schedule of another obra', { ...ANSWER, projectId: 'otra-obra' }],
  ])('refuses %s whole', async (_name, answer) => {
    const { api } = apiAnswering(answer);
    await expect(fetchMySchedule(api, 'p', PROJECT)).rejects.toBeInstanceOf(
      AppError,
    );
  });
});
