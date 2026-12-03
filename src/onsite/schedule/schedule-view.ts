import { bogotaDay } from '../version';
import { scheduleCardOf, ScheduleCardState } from './schedule';
import type { ScheduleCardView } from './schedule';
import type { ScheduleView } from './use-my-schedule';

/** What a home is given to show the card: the card, and what a tap opens. */
export interface ScheduleHomeView {
  card: ScheduleCardView;
  onPress: () => void;
}

/** The card for a home, from what the stack knows of the schedule; null where nothing is shown (no obra, nothing known). */
export function scheduleHomeViewOf(
  view: ScheduleView,
  open: () => void,
  /** The storekeeper's home: the next supply with a date takes the second line. */
  showSupplies = false,
): ScheduleHomeView | null {
  const card = scheduleCardOf({
    enabled: view.enabled,
    copy: view.copy,
    settled: view.settled,
    today: bogotaDay(),
    showSupplies,
  });
  return card.state === ScheduleCardState.HIDDEN
    ? null
    : { card, onPress: open };
}
