/**
 * @jest-environment node
 *
 * A review's marks belong to one report: the resident's five points, the
 * SST's five or the storekeeper's four. The phone reads them against the list
 * that holds them all, and never against another one.
 */
import * as checklist from '~/features/reports/checklist';
import {
  checklistFor,
  ChecklistItem,
  SafetyPoint,
  StorePoint,
} from '~/features/reports/checklist';
import { ReportType } from '~/features/reports/types';
import {
  reviewMarksOf,
  reviewTypeOf,
} from '../../../src/onsite/outbox/review-points';

describe('the report a review belongs to', () => {
  it('is the one whose list holds every point marked, covered or missing', () => {
    expect(
      reviewTypeOf({
        covered: [ChecklistItem.DONE],
        missing: [ChecklistItem.SUPPLIES],
      }),
    ).toBe(ReportType.SITE);
    expect(
      reviewTypeOf({
        covered: [SafetyPoint.TALK, SafetyPoint.HAZARDS],
        missing: [SafetyPoint.PENDING],
      }),
    ).toBe(ReportType.SAFETY);
    expect(
      reviewTypeOf({
        covered: [],
        missing: [...checklistFor(ReportType.STORE)],
      }),
    ).toBe(ReportType.STORE);
  });

  it('is none for marks of two lists, a point no list has, or no marks at all', () => {
    expect(
      reviewTypeOf({
        covered: [ChecklistItem.DONE],
        missing: [SafetyPoint.TALK],
      }),
    ).toBeNull();
    expect(
      reviewTypeOf({ covered: [StorePoint.ISSUES, 'clima'], missing: [] }),
    ).toBeNull();
    expect(reviewTypeOf({ covered: [], missing: [] })).toBeNull();
  });
});

describe('the marks the phone keeps of an answer', () => {
  it('are the points as they came, when one list holds them all', () => {
    expect(
      reviewMarksOf({
        covered: [StorePoint.MOVEMENTS, StorePoint.EXPECTED],
        missing: [StorePoint.ISSUES],
      }),
    ).toEqual({
      covered: [StorePoint.MOVEMENTS, StorePoint.EXPECTED],
      missing: [StorePoint.ISSUES],
    });
    expect(reviewMarksOf({ covered: [], missing: [] })).toEqual({
      covered: [],
      missing: [],
    });
  });

  it('are nothing when the points are not all of one list: never read as another report’s', () => {
    for (const marks of [
      { covered: [ChecklistItem.PEOPLE], missing: [StorePoint.RUNNING_LOW] },
      { covered: [SafetyPoint.INCIDENTS, ChecklistItem.BLOCKERS], missing: [] },
      { covered: [], missing: ['pendiente_nuevo'] },
    ]) {
      expect(reviewMarksOf(marks)).toBeNull();
    }
  });
});

describe('the three lists stay apart (M1)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('no point is on two lists: the site’s, the SST’s and the store’s are pairwise disjoint', () => {
    const types = Object.values(ReportType);
    for (const a of types) {
      for (const b of types) {
        if (a === b) continue;
        const shared = checklistFor(a).filter(point =>
          (checklistFor(b) as readonly string[]).includes(point),
        );
        expect([a, b, shared]).toEqual([a, b, []]);
      }
    }
  });

  it('should a later edit put a point on two lists, a review of only that point is nobody’s, never the first list’s', () => {
    const real = checklistFor;
    jest
      .spyOn(checklist, 'checklistFor')
      .mockImplementation(type =>
        type === ReportType.STORE
          ? [...real(ReportType.STORE), ChecklistItem.SUPPLIES]
          : real(type),
      );
    const marks = { covered: [ChecklistItem.SUPPLIES], missing: [] };
    expect(reviewTypeOf(marks)).toBeNull();
    expect(reviewMarksOf(marks)).toBeNull();
    // A point of one list only still settles it.
    expect(
      reviewTypeOf({
        covered: [ChecklistItem.SUPPLIES, ChecklistItem.DONE],
        missing: [],
      }),
    ).toBe(ReportType.SITE);
  });
});
