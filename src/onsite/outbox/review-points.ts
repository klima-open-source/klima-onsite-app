/**
 * Whose report a review's marks are about. The resident's, the SST's and the
 * storekeeper's lists share no value (`checklistFor`; a test keeps them
 * apart), and the server marks a report with the points of its own list only:
 * a review whose points all sit in exactly one list is that report's; one that
 * mixes lists, names a point no list has (a newer server), or could be read on
 * two lists (should a value ever be shared) is nobody's — the phone shows no
 * marks for it rather than read them as another report's.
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

function nothingMarked(marks: Marks<string>): boolean {
  return marks.covered.length === 0 && marks.missing.length === 0;
}

/**
 * The marks of a review answer, as points of the one list that holds them
 * all; null when no list does, or more than one. No marks at all are kept as
 * they are.
 */
export function reviewMarksOf(
  marks: Marks<string>,
): Pick<ReviewOutcome, 'covered' | 'missing'> | null {
  if (nothingMarked(marks)) return { covered: [], missing: [] };
  const type = reviewTypeOf(marks);
  return type === null ? null : marksOn(type, marks);
}

/** The report a review's marks belong to; null when nothing is marked, or not exactly one list holds them all. */
export function reviewTypeOf(marks: Marks<string>): ReportType | null {
  if (nothingMarked(marks)) return null;
  const holding = REPORT_TYPES.filter(type => marksOn(type, marks) !== null);
  return holding.length === 1 ? holding[0] : null;
}
