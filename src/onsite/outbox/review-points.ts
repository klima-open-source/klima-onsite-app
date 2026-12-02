/**
 * Whose report a review's marks are about. The resident's, the SST's and the
 * storekeeper's lists share no value (`checklistFor`), and the server marks a
 * report with the points of its own list only: a review whose points all sit
 * in one list is that report's; one that mixes lists, or names a point no list
 * has (a newer server), is nobody's — the phone shows no marks for it rather
 * than read them as another report's.
 */
import { checklistFor } from '~/features/reports/checklist';
import type { ReportPoint } from '~/features/reports/checklist';
import type { ReviewOutcome } from '~/features/reports/review';
import { ReportType } from '~/features/reports/types';

const REPORT_TYPES: readonly ReportType[] = Object.values(ReportType);

interface Marks<P> {
  covered: readonly P[];
  missing: readonly P[];
}

/** The values as points of `type`'s list, in the order given; null when one is not on it. */
function pointsOn(
  type: ReportType,
  values: readonly string[],
): ReportPoint[] | null {
  const list = checklistFor(type);
  const points = values.map(value => list.find(point => point === value));
  return points.every((point): point is ReportPoint => point !== undefined)
    ? points
    : null;
}

/** The marks read against `type`'s list: both as its points, or null. */
function marksOn(
  type: ReportType,
  marks: Marks<string>,
): Pick<ReviewOutcome, 'covered' | 'missing'> | null {
  const covered = pointsOn(type, marks.covered);
  const missing = pointsOn(type, marks.missing);
  return covered && missing ? { covered, missing } : null;
}

/**
 * The marks of a review answer, as points of the one list that holds them
 * all; null when no list does. No marks at all are kept as they are.
 */
export function reviewMarksOf(
  marks: Marks<string>,
): Pick<ReviewOutcome, 'covered' | 'missing'> | null {
  for (const type of REPORT_TYPES) {
    const read = marksOn(type, marks);
    if (read) return read;
  }
  return null;
}

/** The report a review's marks belong to; null when nothing is marked or no list holds them all. */
export function reviewTypeOf(marks: Marks<string>): ReportType | null {
  if (marks.covered.length === 0 && marks.missing.length === 0) return null;
  return REPORT_TYPES.find(type => marksOn(type, marks) !== null) ?? null;
}
