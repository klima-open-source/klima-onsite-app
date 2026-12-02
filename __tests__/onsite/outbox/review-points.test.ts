/**
 * @jest-environment node
 *
 * A review's marks belong to one report: the resident's five points, the
 * SST's five or the storekeeper's four. The phone reads them against the list
 * that holds them all, and never against another one.
 */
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
